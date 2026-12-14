import { redirect } from "next/navigation";
import { CAIXA_CLARO_PAINEL } from "@/lib/caixa-claro";

export default function LegacySilvaMattanoPage() {
  redirect(CAIXA_CLARO_PAINEL);
}
