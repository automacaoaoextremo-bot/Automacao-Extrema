-- Caixa Claro OEH02: metadados mínimos de identidade da conta/cartão.
-- MIGRATION ADITIVA. NÃO apaga contas, movimentos, titulares ou famílias.
-- Requer homologação em Supabase de teste antes de aplicar à produção.
BEGIN;
ALTER TABLE public.cc_accounts ADD COLUMN IF NOT EXISTS holder_name text;
ALTER TABLE public.cc_accounts ADD COLUMN IF NOT EXISTS account_suffix text;
ALTER TABLE public.cc_accounts ADD COLUMN IF NOT EXISTS card_suffix text;
ALTER TABLE public.cc_accounts DROP CONSTRAINT IF EXISTS cc_account_suffix_digits;
ALTER TABLE public.cc_accounts ADD CONSTRAINT cc_account_suffix_digits
  CHECK (account_suffix IS NULL OR account_suffix ~ '^[0-9]{4}$');
ALTER TABLE public.cc_accounts DROP CONSTRAINT IF EXISTS cc_card_suffix_digits;
ALTER TABLE public.cc_accounts ADD CONSTRAINT cc_card_suffix_digits
  CHECK (card_suffix IS NULL OR card_suffix ~ '^[0-9]{4}$');
COMMENT ON COLUMN public.cc_accounts.holder_name IS 'Titular confirmado pelo usuário para conferência de extratos (não é autenticação).';
COMMENT ON COLUMN public.cc_accounts.account_suffix IS 'Apenas os quatro últimos dígitos da conta, quando disponíveis.';
COMMENT ON COLUMN public.cc_accounts.card_suffix IS 'Apenas os quatro últimos dígitos do cartão, quando disponíveis.';
COMMIT;
