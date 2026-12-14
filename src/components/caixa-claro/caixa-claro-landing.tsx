"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CaixaClaroModal } from "@/components/caixa-claro/caixa-claro-modal";
import { CAIXA_CLARO_LOGIN } from "@/lib/caixa-claro";

const topics = [
  {
    title: "Por que usar",
    description: "Veja o que já aconteceu e o que ainda precisa ser pago, sem perder de vista o saldo disponível.",
    details: "O Caixa Claro reúne contas cadastradas, rendas, despesas e compromissos futuros. Assim você pode conferir o panorama financeiro antes de assumir uma nova despesa. Os números dependem dos dados registrados e conciliados.",
  },
  {
    title: "Como funciona",
    description: "Cadastre suas contas, confira os lançamentos e acompanhe o caixa futuro.",
    details: "Após entrar, a pessoa autorizada organiza contas e rendas, importa extratos dos bancos suportados, revisa a classificação e registra os próximos compromissos. As transferências entre contas próprias podem ser conciliadas para não duplicar a renda.",
  },
  {
    title: "Privacidade e controle",
    description: "Acesso individual e documentos protegidos, com conferência humana das informações.",
    details: "O acesso requer autenticação e vínculo com uma família autorizada. Extratos e documentos ficam em armazenamento privado. A segurança depende também das permissões configuradas e dos cuidados no uso do dispositivo e da conta.",
  },
];

export function CaixaClaroLanding() {
  const [topic, setTopic] = useState<number | null>(null);
  return (
    <div className="min-h-[100dvh] bg-[#edf4f3] text-[#19384a]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3 py-2 sm:px-5">
          <Link href="/" aria-label="Automação Extrema, início" className="min-w-0">
            <Image src="/ae-logo-horizontal.png" alt="Automação Extrema" width={150} height={45} priority className="h-10 w-auto object-contain" />
          </Link>
          <nav className="flex shrink-0 gap-2 text-xs font-bold sm:text-sm" aria-label="Navegação">
            <Link href="/" className="rounded-full border border-slate-300 px-3 py-2">Voltar</Link>
            <Link href={CAIXA_CLARO_LOGIN} className="rounded-full bg-[#31C16B] px-4 py-2 text-[#00334E]">Entrar</Link>
          </nav>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 border-t border-slate-100 px-2 py-1.5 text-[11px] text-slate-600">
          <span>Uma solução da</span><Link href="/" className="font-black text-[#00334E] underline">Automação Extrema</Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl p-3 sm:p-6">
        <section className="rounded-[28px] bg-gradient-to-br from-[#05344b] to-[#16617b] p-5 text-white shadow-xl sm:p-9">
          <Image src="/caixa-claro/logo-caixa-claro.svg" alt="Caixa Claro" width={540} height={150} priority className="w-full max-w-[320px] rounded-2xl bg-white px-4 py-2 sm:max-w-sm" />
          <p className="mt-6 text-[11px] font-black uppercase tracking-[0.18em] text-[#a7ebc8]">Mais clareza para suas decisões</p>
          <h1 className="mt-2 max-w-2xl text-3xl font-black leading-tight sm:text-5xl">Enxergue os próximos compromissos antes que eles pesem no seu caixa.</h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-100 sm:text-lg">
            Conheça suas entradas, organize suas despesas e acompanhe uma projeção do dinheiro disponível. Tudo em um só lugar, com informações que você pode conferir.
          </p>
          <Link href={CAIXA_CLARO_LOGIN} className="mt-6 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#31C16B] px-5 py-3 text-sm font-black text-[#00334E] shadow-lg sm:w-auto">
            Acessar Caixa Claro
          </Link>
          <div className="mt-6 grid gap-2 sm:grid-cols-3">
            {topics.map((item, i) => (
              <button key={item.title} type="button" onClick={() => setTopic(i)} className="min-h-24 rounded-2xl border border-white/20 bg-white p-4 text-left text-[#19384a] shadow-sm transition hover:bg-[#f3fbf5]">
                <span className="block font-black">{item.title}</span>
                <span className="mt-1 block text-xs leading-relaxed text-slate-600">{item.description}</span>
                <span className="mt-2 block text-[10px] font-black uppercase tracking-wider text-[#007ca3]">Toque para ver</span>
              </button>
            ))}
          </div>
          <p className="mt-4 text-xs text-slate-200">Os resultados dependem da qualidade dos dados registrados. A ferramenta não movimenta dinheiro por você.</p>
        </section>
      </main>
      <CaixaClaroModal open={topic !== null} title={topic !== null ? topics[topic].title : "Informações"} onClose={() => setTopic(null)}>
        <p className="text-base leading-relaxed text-slate-700">{topic !== null ? topics[topic].details : ""}</p>
        <Link href={CAIXA_CLARO_LOGIN} className="mt-5 inline-flex rounded-xl bg-[#00334E] px-5 py-3 text-sm font-bold text-white">Entrar no Caixa Claro</Link>
      </CaixaClaroModal>
    </div>
  );
}
