"use client";

import Image from "next/image";
import Link from "next/link";

export function CaixaClaroHeader({
  familyName,
  memberName,
  onHome,
  onHelp,
  onAccess,
  onSignOut,
}: {
  familyName: string;
  memberName: string;
  onHome: () => void;
  onHelp: () => void;
  onAccess: () => void;
  onSignOut: () => void;
}) {
  return (
    <header className="shrink-0 border-b border-slate-200 bg-white text-[#17374a] shadow-sm">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-3 py-2 sm:px-5">
        <Image src="/caixa-claro/logo-caixa-claro.svg" alt="Caixa Claro" width={200} height={60} className="h-11 w-auto max-w-[45%] object-contain" priority />
        <div className="min-w-0 text-right">
          <span className="block truncate text-[10px] text-slate-600">{familyName}</span>
          <span className="block max-w-[150px] truncate text-sm font-black sm:max-w-[300px]">Olá, {memberName}</span>
        </div>
      </div>
      <nav className="mx-auto grid max-w-6xl grid-cols-4 gap-1 px-3 pb-2 text-[11px] font-bold sm:flex sm:justify-end sm:gap-2 sm:px-5 sm:text-sm" aria-label="Navegação Caixa Claro">
        <button type="button" onClick={onHome} className="rounded-xl border border-slate-200 px-2 py-2">Início</button>
        <button type="button" onClick={onHelp} className="rounded-xl border border-slate-200 px-2 py-2">Dúvidas?</button>
        <button type="button" onClick={onAccess} className="rounded-xl border border-slate-200 px-2 py-2">Meu acesso</button>
        <button type="button" onClick={onSignOut} className="rounded-xl bg-[#07503c] px-2 py-2 text-white">Sair</button>
      </nav>
      <div className="flex shrink-0 items-center justify-center gap-2 border-t border-slate-200 bg-[#f8faf9] px-2 py-1 text-center text-[10px] text-slate-600 sm:text-xs">
        <span>Desenvolvido por</span>
        <Link href="/" aria-label="Conheça a Automação Extrema">
          <Image src="/ae-logo-horizontal.png" width={110} height={27} alt="Automação Extrema" className="h-6 w-auto object-contain" />
        </Link>
        <span className="hidden sm:inline">Clique no logo e nos conheça</span>
      </div>
    </header>
  );
}
