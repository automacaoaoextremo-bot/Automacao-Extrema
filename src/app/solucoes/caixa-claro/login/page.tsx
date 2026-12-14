"use client";

import Image from "next/image";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CAIXA_CLARO_BASE, CAIXA_CLARO_SILVAMATTANO } from "@/lib/caixa-claro";
import { supabaseBrowser } from "@/lib/supabase-browser";

export default function CaixaClaroLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    // Links de recuperação/convite devem permitir definir a senha antes de redirecionar.
    const isRecoveryLink = /(?:^|[?#&])type=(?:recovery|invite)(?:&|$)|(?:^|[?&])modo=(?:convite|recuperacao)(?:&|$)/.test(window.location.hash + "&" + window.location.search);
    const { data: { subscription } } = supabaseBrowser.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
    });
    void supabaseBrowser.auth.getSession().then(({ data }) => {
      // Atualiza o estado na resposta assíncrona, não no corpo do efeito.
      if (isRecoveryLink) {
        setRecovery(true);
      } else if (data.session) {
        router.replace(CAIXA_CLARO_SILVAMATTANO);
      }
    });
    return () => subscription.unsubscribe();
  }, [router]);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setMessage("");
    const { error } = await supabaseBrowser.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      setMessage("Não foi possível entrar. Confira os dados ou recupere sua senha.");
      setLoading(false);
      return;
    }
    router.replace(CAIXA_CLARO_SILVAMATTANO);
  }

  async function sendReset() {
    if (!email.trim()) { setMessage("Informe seu e-mail para solicitar a recuperação."); return; }
    setLoading(true);
    const redirectTo = `${window.location.origin}${CAIXA_CLARO_BASE}/login?modo=recuperacao`;
    const { error } = await supabaseBrowser.auth.resetPasswordForEmail(email.trim(), { redirectTo });
    setMessage(error ? "Não foi possível enviar as instruções agora." : "Se o e-mail estiver cadastrado, você receberá instruções para definir outra senha.");
    setLoading(false);
  }

  async function updatePassword(event: FormEvent) {
    event.preventDefault();
    if (newPassword.length < 8 || newPassword !== confirmPassword) {
      setMessage("A senha precisa ter ao menos 8 caracteres e corresponder à confirmação.");
      return;
    }
    setLoading(true);
    const { error } = await supabaseBrowser.auth.updateUser({ password: newPassword });
    if (error) { setMessage("O link pode ter expirado. Solicite outro link de recuperação."); setLoading(false); return; }
    setMessage("Senha definida. Você será direcionado ao painel.");
    router.replace(CAIXA_CLARO_SILVAMATTANO);
  }

  return (
    <div className="min-h-[100dvh] bg-[#edf4f3] text-[#17374a]">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3 py-2">
          <Link href={CAIXA_CLARO_BASE} aria-label="Voltar ao Caixa Claro"><Image src="/caixa-claro/logo-caixa-claro.svg" alt="Caixa Claro" width={220} height={65} priority className="h-11 w-auto object-contain" /></Link>
          <Link href={CAIXA_CLARO_BASE} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-bold">Voltar</Link>
        </div>
        <div className="flex items-center justify-center gap-2 border-t border-slate-100 py-1.5 text-[11px] text-slate-600">
          <span>Desenvolvido por</span><Link href="/"><Image src="/ae-logo-horizontal.png" alt="Automação Extrema" width={104} height={27} className="h-6 w-auto object-contain" /></Link>
          <span className="hidden sm:inline">Clique no logo e nos conheça</span>
        </div>
      </header>
      <main className="mx-auto flex max-w-xl justify-center px-3 py-6 sm:py-12">
        <section className="w-full rounded-[26px] bg-[#103f3c] p-3 shadow-xl sm:p-5">
          <p className="px-3 pb-3 text-xs font-black uppercase tracking-[0.15em] text-[#a6e7cb]">Caixa Claro · Acesso seguro</p>
          <form onSubmit={recovery ? updatePassword : signIn} className="rounded-[20px] bg-white p-5 sm:p-7">
            <h1 className="text-2xl font-black">{recovery ? "Defina sua senha" : "Entre para continuar"}</h1>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">{recovery ? "Escolha uma nova senha para acessar seu painel." : "Consulte suas finanças com o acesso individual autorizado para sua conta."}</p>
            {!recovery ? (
              <>
                <label htmlFor="cc-email" className="mt-5 block text-sm font-bold">E-mail</label>
                <input id="cc-email" required type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="seu@email.com" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3 text-base outline-none focus:border-[#007ca3]" />
                <label htmlFor="cc-password" className="mt-4 block text-sm font-bold">Senha</label>
                <div className="mt-1 flex overflow-hidden rounded-xl border border-slate-300 focus-within:border-[#007ca3]">
                  <input id="cc-password" required type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="min-w-0 flex-1 px-3 py-3 text-base outline-none" />
                  <button type="button" onClick={() => setShowPassword(v => !v)} className="px-3 text-sm font-semibold">{showPassword ? "Ocultar" : "Mostrar"}</button>
                </div>
              </>
            ) : (
              <>
                <label htmlFor="cc-new-password" className="mt-5 block text-sm font-bold">Nova senha</label>
                <input id="cc-new-password" required type="password" minLength={8} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3" />
                <label htmlFor="cc-confirm-password" className="mt-4 block text-sm font-bold">Confirme a senha</label>
                <input id="cc-confirm-password" required type="password" minLength={8} autoComplete="new-password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-3" />
              </>
            )}
            <button type="submit" disabled={loading} className="mt-5 w-full rounded-xl bg-[#07503c] px-4 py-3 font-black text-white disabled:opacity-50">{loading ? "Processando…" : recovery ? "Salvar nova senha" : "Entrar no Caixa Claro"}</button>
            {!recovery && <button type="button" disabled={loading} onClick={() => void sendReset()} className="mt-3 w-full rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold">Esqueci minha senha</button>}
            {message && <p role="status" className="mt-3 rounded-xl bg-slate-100 p-3 text-sm leading-relaxed">{message}</p>}
          </form>
          <p className="px-3 py-3 text-xs text-slate-200">Ainda não tem acesso? Peça o convite ao responsável pelo cadastro financeiro.</p>
        </section>
      </main>
    </div>
  );
}
