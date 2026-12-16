"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { CaixaClaroModal } from "@/components/caixa-claro/caixa-claro-modal";
import { CAIXA_CLARO_LOGIN } from "@/lib/caixa-claro";

type ModalView = "cadastro" | number | null;

/** Conteúdo explicativo fica exclusivamente dentro dos pop-ups. */
const topics = [
  {
    title: "Por que usar",
    details:
      "Organize as informações financeiras em um único lugar para entender o saldo disponível, as receitas, as despesas e os próximos compromissos. Com os registros conferidos, o Caixa Claro ajuda a planejar gastos e identificar o que merece atenção antes de uma decisão.",
  },
  {
    title: "Como funciona",
    details:
      "Depois de entrar com seu acesso autorizado, cadastre suas contas e rendas, registre compromissos e confira as movimentações. É possível importar extratos dos formatos já suportados, revisar a classificação dos lançamentos e acompanhar projeções. Transferências entre contas próprias podem ser conciliadas para evitar contagem duplicada.",
  },
  {
    title: "Serviços atendidos",
    details:
      "O Caixa Claro ajuda no acompanhamento de contas, receitas, despesas, compromissos futuros, documentos financeiros e movimentações bancárias compatíveis com os formatos disponíveis. A importação e a conciliação dependem de conferência; outros bancos, cartões e automações podem exigir novas integrações.",
  },
] as const;

export function CaixaClaroLanding() {
  const [modalView, setModalView] = useState<ModalView>(null);
  const isCadastro = modalView === "cadastro";
  const selectedTopic = typeof modalView === "number" ? topics[modalView] : null;
  const modalTitle = isCadastro ? "Cadastrar no Caixa Claro" : selectedTopic?.title ?? "Informações";

  function closeModal() {
    setModalView(null);
  }

  return (
    <div className="min-h-[100dvh] bg-[#edf4f3] text-[#19384a]">
      <header className="border-b border-slate-200 bg-white shadow-sm">
        {/* Primeira linha: identidade da solução e ações, conforme o padrão RMC. */}
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-5">
          <Link href="/solucoes/caixa-claro" aria-label="Caixa Claro, página inicial" className="flex min-w-0 shrink items-center">
            <Image
              src="/caixa-claro/logo-caixa-claro.svg"
              alt="Caixa Claro"
              width={190}
              height={64}
              priority
              className="h-12 w-auto max-w-[144px] object-contain sm:h-16 sm:max-w-[190px]"
            />
          </Link>
          <nav className="flex shrink-0 items-center gap-1.5 text-xs font-bold sm:gap-2 sm:text-sm" aria-label="Navegação Caixa Claro">
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setModalView("cadastro")}
              className="min-h-10 rounded-full bg-[#31C16B] px-3 py-2 text-[#00334E] transition hover:bg-[#49da81] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007ca3] sm:px-4"
            >
              Cadastrar
            </button>
            <Link
              href={CAIXA_CLARO_LOGIN}
              className="inline-flex min-h-10 items-center justify-center rounded-full border border-slate-300 px-3 py-2 text-[#17374a] transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#007ca3] sm:px-4"
            >
              Entrar
            </Link>
          </nav>
        </div>
        {/* Segunda linha: crédito Automação Extrema, sem duplicar o logo no corpo. */}
        <div className="flex min-h-10 flex-wrap items-center justify-center gap-2 border-t border-slate-200 bg-[#fdfdfb] px-3 py-1 text-center text-[11px] font-semibold text-[#455f6c]">
          <span>Desenvolvido por</span>
          <Link href="/" aria-label="Conheça a Automação Extrema">
            <Image src="/ae-logo-horizontal.png" alt="Automação Extrema" width={110} height={27} className="h-7 w-auto object-contain" />
          </Link>
          <span>Clique no logo e nos conheça</span>
        </div>
      </header>

      <main className="mx-auto flex min-h-[calc(100dvh-140px)] max-w-4xl flex-col px-3 py-3 sm:px-5 sm:py-5">
        <section className="flex flex-1 flex-col justify-center rounded-[28px] bg-gradient-to-br from-[#05344b] to-[#16617b] p-5 text-white shadow-lg sm:p-9">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#a7ebc8]">Caixa Claro · Mais clareza para suas decisões</p>
          <h1 className="mt-3 max-w-2xl text-3xl font-black leading-tight sm:text-5xl">
            Enxergue os próximos compromissos antes que eles pesem no seu caixa.
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-100 sm:text-base">
            Conheça suas entradas, organize suas despesas e acompanhe uma projeção do dinheiro disponível com informações que você pode conferir.
          </p>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => setModalView("cadastro")}
            className="mt-5 inline-flex min-h-11 w-fit items-center justify-center rounded-full bg-[#31C16B] px-5 py-3 text-sm font-black text-[#00334E] transition hover:bg-[#49da81] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Quero cadastrar
          </button>

          {/* Somente títulos e chamada: detalhes aparecem após abrir o pop-up. */}
          <div className="mt-5 grid gap-2 sm:grid-cols-3">
            {topics.map((item, index) => (
              <button
                key={item.title}
                type="button"
                aria-haspopup="dialog"
                onClick={() => setModalView(index)}
                className="min-h-[70px] rounded-xl border border-white/30 bg-white p-3 text-left text-sm text-[#254355] shadow-sm transition hover:bg-[#f3fbf5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                <span className="block font-black">{item.title}</span>
                <span className="mt-1 block text-[10px] font-bold uppercase tracking-wide text-[#13825f]">Toque para ver</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-200">
            As projeções dependem da qualidade dos dados. O Caixa Claro não movimenta dinheiro e o acesso aos dados financeiros exige autorização.
          </p>
        </section>
      </main>

      <CaixaClaroModal open={modalView !== null} title={modalTitle} onClose={closeModal}>
        {isCadastro ? (
          <div className="space-y-4 text-sm leading-relaxed text-slate-700">
            <p>
              O cadastro no Caixa Claro é realizado <strong>por convite de um responsável autorizado</strong>,
              para manter os dados financeiros de cada família protegidos.
            </p>
            <p>
              Se sua família já utiliza a solução, solicite o convite ao responsável pelo cadastro.
              O responsável poderá convidar novos membros após entrar no próprio painel, em <strong>Cadastros</strong>.
            </p>
            <p>
              Se você recebeu o convite por e-mail, abra o link recebido para definir sua senha.
              Depois, entre normalmente no Caixa Claro.
            </p>
            <Link
              href={CAIXA_CLARO_LOGIN}
              onClick={closeModal}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#07503c] px-5 py-3 font-bold text-white hover:bg-[#0a684e]"
            >
              Já tenho acesso ou convite
            </Link>
          </div>
        ) : (
          <div className="space-y-5 text-sm leading-relaxed text-slate-700">
            <p>{selectedTopic?.details ?? ""}</p>
            <Link
              href={CAIXA_CLARO_LOGIN}
              onClick={closeModal}
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#07503c] px-5 py-3 font-bold text-white hover:bg-[#0a684e]"
            >
              Entrar no Caixa Claro
            </Link>
          </div>
        )}
      </CaixaClaroModal>
    </div>
  );
}
