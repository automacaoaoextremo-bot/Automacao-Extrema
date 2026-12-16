import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import {
  BazarItemInput,
  BazarOrderInput,
  getBazarEvent,
  getBazarEventFromRequest,
  makeOrderCode,
  normalizeClientName,
  onlyDigits,
  orderSignature,
  orderTotal,
  requireBazarSession,
  sessionErrorStatus,
} from "@/lib/bazar-sementinha";
import { validateSectorOrder, SectorOrderError } from "@/lib/bazar-sector-order";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type OrderStatus = "aberto" | "cancelado" | "excluido";
type PaymentStatus = "pendente" | "pago";

type BazarOrderPatchBody = {
  id?: string;
  status?: OrderStatus | string;
  payment_status?: PaymentStatus | string;
  clientName?: string;
  whatsapp?: string | null;
  notes?: string | null;
  items?: Partial<BazarItemInput>[];
  attemptId?: string | null;
  [key: string]: unknown;
};

type BazarOrderRow = {
  id: string;
  event_id: string;
  client_id: string;
  code: string;
  status: string;
  payment_status: string;
  total_amount: number | string;
  notes?: string | null;
  dedupe_signature?: string;
  created_at?: string;
  updated_at?: string;
};

type BazarClientRow = {
  id: string;
  name: string;
  whatsapp?: string | null;
  public_token?: string | null;
  is_corrente?: boolean | null;
  corrente_identified_at?: string | null;
  [key: string]: unknown;
};

type BazarOrderItemRow = {
  id: string;
  event_id?: string;
  order_id: string;
  kind?: string | null;
  source_id?: string | null;
  name: string;
  category_path?: string | null;
  quantity: number;
  unit_price?: number | string | null;
  total_price: number | string;
  [key: string]: unknown;
};

type BazarPaymentRow = {
  id: string;
  order_ids?: string[] | null;
  [key: string]: unknown;
};

export async function GET(request: Request) {
  try {
    await requireBazarSession(request);
    const event = await getBazarEventFromRequest(request);

    const { data, error } = await supabaseAdmin
      .from("bazar_orders")
      .select("*")
      .eq("event_id", event.id)
      .neq("status", "excluido")
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) throw error;

    const orders = await enrichOrders((data || []) as BazarOrderRow[], event.id);
    return NextResponse.json({ orders });
  } catch (error) {
    console.error("[bazar-sementinha/orders][GET]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao carregar pedidos." }, { status: sessionErrorStatus(error) });
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as BazarOrderInput;
    const clientName = body.clientName?.trim();
    const items = Array.isArray(body.items) ? body.items : [];

    if (!clientName) {
      return NextResponse.json({ error: "Informe o nome do cliente." }, { status: 400 });
    }

    const validItems: BazarItemInput[] = items
      .map((item): BazarItemInput => {
        const kind: BazarItemInput["kind"] = item.kind === "menu" ? "menu" : "bazar";

        return {
          kind,
          name: String(item.name || "").trim(),
          quantity: Number(item.quantity || 0),
          unitPrice: Number(item.unitPrice || 0),
          categoryPath: item.categoryPath || null,
          sourceId: item.sourceId || null,
          sectorKey: typeof item.sectorKey === "string" ? item.sectorKey : null,
          originalItemId: typeof item.originalItemId === "string" ? item.originalItemId : null,
        };
      })
      .filter((item): item is BazarItemInput => item.name.length > 0 && item.quantity > 0 && item.unitPrice >= 0);

    if (validItems.length === 0 || validItems.length !== items.length) {
      return NextResponse.json({ error: "Inclua pelo menos um item no pedido." }, { status: 400 });
    }

    const event = await getBazarEvent();
    if (body.eventId && body.eventId !== event.id) return NextResponse.json({error:"Evento mudou. Recarregue Pedidos antes de continuar."},{status:409});
    await validateSectorOrder(event, validItems);
    const normalizedName = normalizeClientName(clientName);
    const totalAmount = orderTotal(validItems);
    const signature = orderSignature({ ...body, clientName, items: validItems });
    const attemptId = body.attemptId?.trim() || randomUUID();

    const { data: attempt, error: attemptReadError } = await supabaseAdmin
      .from("bazar_order_attempts")
      .select("order_id")
      .eq("event_id", event.id)
      .eq("attempt_id", attemptId)
      .maybeSingle();

    if (attemptReadError) throw attemptReadError;

    if (attempt?.order_id) {
      const existing = await readOrder(attempt.order_id);
      return NextResponse.json({ order: existing, reused: true, reason: "attempt_id" });
    }

    const since = new Date(Date.now() - 15_000).toISOString();
    const { data: duplicate, error: duplicateError } = await supabaseAdmin
      .from("bazar_orders")
      .select("id")
      .eq("event_id", event.id)
      .eq("dedupe_signature", signature)
      .gte("created_at", since)
      .neq("status", "cancelado")
      .neq("status", "excluido")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (duplicateError) throw duplicateError;

    if (duplicate?.id) {
      const { error: attemptUpsertError } = await supabaseAdmin
        .from("bazar_order_attempts")
        .upsert({ event_id: event.id, attempt_id: attemptId, order_id: duplicate.id }, { onConflict: "event_id,attempt_id" });

      if (attemptUpsertError) throw attemptUpsertError;

      const existing = await readOrder(duplicate.id);
      return NextResponse.json({ order: existing, reused: true, reason: "identical_15s" });
    }

    const { data: existingClient, error: existingClientError } = await supabaseAdmin
      .from("bazar_clients")
      .select("id,is_corrente,corrente_identified_at,whatsapp")
      .eq("event_id", event.id)
      .eq("normalized_name", normalizedName)
      .maybeSingle();

    if (existingClientError) throw existingClientError;

    const requestedCorrente = typeof body.isCorrente === "boolean" ? body.isCorrente : null;
    const alreadyIdentified = typeof existingClient?.is_corrente === "boolean";

    if (event.require_corrente_identification === true && !alreadyIdentified && requestedCorrente === null) {
      return NextResponse.json(
        { error: "Informe se o cliente é Filho da Corrente do Tucxa antes de criar o primeiro pedido deste bazar.", code: "CORRENTE_IDENTIFICATION_REQUIRED" },
        { status: 400 },
      );
    }

    const nowIso = new Date().toISOString();
    const clientPayload: Record<string, unknown> = {
      event_id: event.id,
      name: clientName,
      normalized_name: normalizedName,
      whatsapp: body.whatsapp ? onlyDigits(body.whatsapp) : existingClient?.whatsapp || null,
      updated_at: nowIso,
    };

    if (requestedCorrente !== null) {
      clientPayload.is_corrente = requestedCorrente;
      clientPayload.corrente_identified_at = nowIso;
    }

    const { data: client, error: clientError } = await supabaseAdmin
      .from("bazar_clients")
      .upsert(clientPayload, { onConflict: "event_id,normalized_name" })
      .select("*")
      .single();

    if (clientError || !client) throw clientError || new Error("Não foi possível salvar o cliente.");

    const { data: order, error: orderError } = await supabaseAdmin
      .from("bazar_orders")
      .insert({
        event_id: event.id,
        client_id: client.id,
        code: makeOrderCode(),
        status: "aberto",
        payment_status: "pendente",
        total_amount: totalAmount,
        notes: body.notes || null,
        dedupe_signature: signature,
      })
      .select("*")
      .single();

    if (orderError || !order) throw orderError || new Error("Não foi possível criar o pedido.");

    const rows = validItems.map((item) => ({
      event_id: event.id,
      order_id: order.id,
      kind: item.kind,
      source_id: item.sourceId || null,
      name: item.name,
      category_path: item.categoryPath || null,
      sector_key: item.sectorKey || null,
      sector_name: item.sectorName || null,
      sector_unit: item.sectorUnit || null,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      total_price: item.quantity * item.unitPrice,
    }));

    const { error: itemsError } = await supabaseAdmin.from("bazar_order_items").insert(rows);
    if (itemsError) throw itemsError;

    const { error: attemptUpsertError } = await supabaseAdmin
      .from("bazar_order_attempts")
      .upsert({ event_id: event.id, attempt_id: attemptId, order_id: order.id }, { onConflict: "event_id,attempt_id" });

    if (attemptUpsertError) throw attemptUpsertError;

    const created = await readOrder(order.id);
    return NextResponse.json({ order: created, reused: false });
  } catch (error) {
    console.error("[bazar-sementinha/orders][POST]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao criar pedido." }, { status: error instanceof SectorOrderError ? 400 : 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as BazarOrderPatchBody;
    const id = String(body.id || "");
    if (!id) return NextResponse.json({ error: "ID do pedido obrigatório." }, { status: 400 });

    const event = await getBazarEventFromRequest(request, body as Record<string, unknown>);

    try {
      await requireBazarSession(request);
    } catch (sessionError) {
      const attemptId = String(body.attemptId || "").trim();
      if (!attemptId) throw sessionError;

      const { data: attempt, error: attemptError } = await supabaseAdmin
        .from("bazar_order_attempts")
        .select("order_id")
        .eq("event_id", event.id)
        .eq("attempt_id", attemptId)
        .eq("order_id", id)
        .maybeSingle();

      if (attemptError) throw attemptError;
      if (!attempt) throw sessionError;
    }
    const { data: currentOrder, error: currentOrderError } = await supabaseAdmin
      .from("bazar_orders")
      .select("*")
      .eq("event_id", event.id)
      .eq("id", id)
      .single();

    if (currentOrderError || !currentOrder) throw currentOrderError || new Error("Pedido não encontrado.");

    if (currentOrder.payment_status === "pago" && ("items" in body || "clientName" in body || "whatsapp" in body || body.status === "cancelado" || body.status === "excluido")) {
      return NextResponse.json({ error: "Pedido pago não pode ser editado ou cancelado." }, { status: 400 });
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };

    if ("status" in body) {
      const status = String(body.status || "") as OrderStatus;
      if (!["aberto", "cancelado", "excluido"].includes(status)) return NextResponse.json({ error: "Status inválido." }, { status: 400 });
      patch.status = status;
    }

    if ("payment_status" in body) {
      const paymentStatus = String(body.payment_status || "") as PaymentStatus;
      if (!["pendente", "pago"].includes(paymentStatus)) return NextResponse.json({ error: "Status de pagamento inválido." }, { status: 400 });
      patch.payment_status = paymentStatus;
    }

    if ("notes" in body) patch.notes = body.notes ? String(body.notes) : null;

    let validatedItems: BazarItemInput[] | null = null;
    if ("items" in body) {
      const items: Partial<BazarItemInput>[] = Array.isArray(body.items) ? body.items : [];
      const validItems: BazarItemInput[] = items
        .map((item: Partial<BazarItemInput>): BazarItemInput => {
          const kind: BazarItemInput["kind"] = item.kind === "menu" ? "menu" : "bazar";
          return {
            kind,
            name: String(item.name || "").trim(),
            quantity: Number(item.quantity || 0),
            unitPrice: Number(item.unitPrice || 0),
            categoryPath: item.categoryPath || null,
            sourceId: item.sourceId || null,
          sectorKey: typeof item.sectorKey === "string" ? item.sectorKey : null,
          originalItemId: typeof item.originalItemId === "string" ? item.originalItemId : null,
          };
        })
        .filter((item: BazarItemInput): item is BazarItemInput => item.name.length > 0 && item.quantity > 0 && item.unitPrice >= 0);

      if (validItems.length === 0 || validItems.length !== items.length) {
        return NextResponse.json({ error: "Mantenha pelo menos um item válido no pedido." }, { status: 400 });
      }

      await validateSectorOrder(event, validItems, id);
      validatedItems = validItems;
    }

    let clientNameForSignature = "";

    if ("clientName" in body || "whatsapp" in body) {
      const requestedClientName = String(body.clientName || "").trim();

      if (requestedClientName) {
        clientNameForSignature = requestedClientName;
        const normalizedName = normalizeClientName(requestedClientName);
        const { data: currentClientForEdit, error: currentClientForEditError } = await supabaseAdmin
          .from("bazar_clients")
          .select("is_corrente,corrente_identified_at,whatsapp")
          .eq("id", currentOrder.client_id)
          .maybeSingle();
        if (currentClientForEditError) throw currentClientForEditError;

        const editedClientPayload: Record<string, unknown> = {
          event_id: event.id,
          name: requestedClientName,
          normalized_name: normalizedName,
          whatsapp: "whatsapp" in body ? (body.whatsapp ? onlyDigits(String(body.whatsapp)) : null) : currentClientForEdit?.whatsapp || null,
          updated_at: new Date().toISOString(),
        };
        if (typeof currentClientForEdit?.is_corrente === "boolean") {
          editedClientPayload.is_corrente = currentClientForEdit.is_corrente;
          editedClientPayload.corrente_identified_at = currentClientForEdit.corrente_identified_at || new Date().toISOString();
        }

        const { data: client, error: clientError } = await supabaseAdmin
          .from("bazar_clients")
          .upsert(editedClientPayload, { onConflict: "event_id,normalized_name" })
          .select("*")
          .single();

        if (clientError || !client) throw clientError || new Error("Não foi possível atualizar o cliente.");
        patch.client_id = client.id;
      } else if ("whatsapp" in body) {
        const { error: clientError } = await supabaseAdmin
          .from("bazar_clients")
          .update({ whatsapp: body.whatsapp ? onlyDigits(String(body.whatsapp)) : null, updated_at: new Date().toISOString() })
          .eq("id", currentOrder.client_id);
        if (clientError) throw clientError;
      }
    }

    if (!clientNameForSignature) {
      const { data: currentClient, error: currentClientError } = await supabaseAdmin
        .from("bazar_clients")
        .select("name")
        .eq("id", patch.client_id || currentOrder.client_id)
        .maybeSingle();
      if (currentClientError) throw currentClientError;
      clientNameForSignature = String(currentClient?.name || body.clientName || "Cliente");
    }

    if (validatedItems) {
      const validItems = validatedItems;
      const totalAmount = orderTotal(validItems);
      patch.total_amount = totalAmount;
      patch.dedupe_signature = orderSignature({ clientName: clientNameForSignature, whatsapp: body.whatsapp || null, notes: body.notes || null, items: validItems });

      const rows = validItems.map((item) => ({
        event_id: event.id,
        order_id: id,
        kind: item.kind,
        source_id: item.sourceId || null,
        name: item.name,
        category_path: item.categoryPath || null,
      sector_key: item.sectorKey || null,
      sector_name: item.sectorName || null,
      sector_unit: item.sectorUnit || null,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        total_price: item.quantity * item.unitPrice,
      }));

      const { error: replaceError } = await supabaseAdmin.rpc("bazar_bs_replace_items", {p_id:id,p_event:event.id,p_updated_at:currentOrder.updated_at,p_items:rows,p_patch:patch});
      if (replaceError) {
        if (replaceError.code === "40001") return NextResponse.json({error:"Pedido alterado ou pago durante a edição. Atualize e tente novamente."},{status:409});
        throw replaceError;
      }
      return NextResponse.json({order:await readOrder(id)});
    }

    const { data: order, error: orderError } = await supabaseAdmin.from("bazar_orders").update(patch).eq("id", id).select("*").single();
    if (orderError || !order) throw orderError || new Error("Não foi possível atualizar o pedido.");

    return NextResponse.json({ order: await readOrder(id) });
  } catch (error) {
    console.error("[bazar-sementinha/orders][PATCH]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao atualizar pedido." }, { status: error instanceof SectorOrderError ? 400 : sessionErrorStatus(error) });
  }
}

export async function DELETE(request: Request) {
  try {
    await requireBazarSession(request);
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) return NextResponse.json({ error: "ID do pedido obrigatório." }, { status: 400 });
    const event = await getBazarEventFromRequest(request);

    const { data, error } = await supabaseAdmin
      .from("bazar_orders")
      .update({ status: "excluido", updated_at: new Date().toISOString() })
      .eq("event_id", event.id)
      .eq("id", id)
      .select("*")
      .single();

    if (error || !data) throw error || new Error("Não foi possível excluir o pedido.");
    return NextResponse.json({ ok: true, order: data });
  } catch (error) {
    console.error("[bazar-sementinha/orders][DELETE]", error);
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erro ao excluir pedido." }, { status: sessionErrorStatus(error) });
  }
}

async function readOrder(orderId: string) {
  const { data, error } = await supabaseAdmin.from("bazar_orders").select("*").eq("id", orderId).single();
  if (error) throw error;

  const [order] = await enrichOrders([data as BazarOrderRow], data.event_id);
  return order;
}

async function enrichOrders(orderRows: BazarOrderRow[], eventId: string) {
  if (orderRows.length === 0) return [];

  const orderIds = orderRows.map((order) => order.id);
  const clientIds = [...new Set(orderRows.map((order) => order.client_id).filter(Boolean))];

  const [clientsResult, itemsResult, paymentsResult] = await Promise.all([
    clientIds.length > 0
      ? supabaseAdmin.from("bazar_clients").select("*").in("id", clientIds)
      : Promise.resolve({ data: [], error: null }),
    supabaseAdmin.from("bazar_order_items").select("*").in("order_id", orderIds).order("created_at", { ascending: true }),
    supabaseAdmin.from("bazar_payments").select("*").eq("event_id", eventId).order("created_at", { ascending: false }).limit(1000),
  ]);

  if (clientsResult.error) throw clientsResult.error;
  if (itemsResult.error) throw itemsResult.error;
  if (paymentsResult.error) throw paymentsResult.error;

  const clients = new Map((clientsResult.data || []).map((client) => [(client as BazarClientRow).id, client as BazarClientRow]));
  const itemsByOrder = new Map<string, BazarOrderItemRow[]>();
  const paymentsByOrder = new Map<string, BazarPaymentRow[]>();

  for (const item of (itemsResult.data || []) as BazarOrderItemRow[]) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  for (const payment of (paymentsResult.data || []) as BazarPaymentRow[]) {
    for (const orderId of payment.order_ids || []) {
      if (!orderIds.includes(orderId)) continue;
      const list = paymentsByOrder.get(orderId) || [];
      list.push(payment);
      paymentsByOrder.set(orderId, list);
    }
  }

  return orderRows.map((order) => ({
    ...order,
    client: clients.get(order.client_id) || null,
    items: itemsByOrder.get(order.id) || [],
    payments: paymentsByOrder.get(order.id) || [],
  }));
}
