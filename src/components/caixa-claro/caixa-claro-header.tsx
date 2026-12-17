"use client";

import Image from "next/image";
import Link from "next/link";

/** Cabeçalho compartilhado do Caixa Claro após a autenticação: sempre duas linhas. */
export function CaixaClaroHeader({
  memberName,
  onSignOut,
}: {
  memberName: string;
  onSignOut: () => void;
}) {
  return (
    <header className="shrink-0 border-b border-slate-200 bg-white text-[#17374a] shadow-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-5">
        <Link href="/solucoes/caixa-claro/painel" aria-label="Caixa Claro — painel">
          <Image src="/caixa-claro/logo-caixa-claro.svg" alt="Caixa Claro" width={200} height={60} className="h-11 w-auto max-w-[145px] object-contain sm:h-12 sm:max-w-[190px]" priority />
        </Link>
        <div className="flex min-w-0 items-center justify-end gap-2 sm:gap-3">
          <span className="max-w-[125px] truncate text-right text-xs font-black sm:max-w-[300px] sm:text-sm">Olá, {memberName}</span>
          <button type="button" onClick={onSignOut} className="shrink-0 rounded-xl bg-[#07503c] px-4 py-2.5 text-xs font-black text-white hover:bg-[#0a684e] sm:text-sm">Sair</button>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-center gap-2 border-t border-slate-200 bg-[#f8faf9] px-2 py-1 text-center text-[10px] text-slate-600 sm:text-xs">
        <span>Desenvolvido por</span>
        <Link href="/" aria-label="Conheça a Automação Extrema">
          <Image src="/ae-logo-horizontal.png" width={110} height={27} alt="Automação Extrema" className="h-6 w-auto object-contain" />
        </Link>
        <span>Clique no logo e nos conheça</span>
      </div>
    </header>
  );
}
