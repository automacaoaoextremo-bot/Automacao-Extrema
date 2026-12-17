-- CAIXA CLARO / OEH02 — DIAGNÓSTICO SOMENTE LEITURA.
-- ATENÇÃO: Execute somente no Supabase de STAGING ou, após aprovação,
-- no projeto correto, com conta autorizada. NÃO apaga nem altera registros.
-- O resultado NÃO autoriza exclusão de registros reais.
WITH alvo AS (SELECT id, slug FROM public.cc_families WHERE slug = 'silvamattano')
SELECT 'famílias' AS tipo, COUNT(*) AS quantidade FROM alvo
UNION ALL SELECT 'membros', COUNT(*) FROM public.cc_family_members WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'contas/cartões', COUNT(*) FROM public.cc_accounts WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'importações', COUNT(*) FROM public.cc_import_batches WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'lançamentos', COUNT(*) FROM public.cc_transactions WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'saldos históricos', COUNT(*) FROM public.cc_balance_snapshots WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'rendas', COUNT(*) FROM public.cc_income_events WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'agenda', COUNT(*) FROM public.cc_planned_items WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'documentos (metadados)', COUNT(*) FROM public.cc_documents WHERE family_id IN (SELECT id FROM alvo)
UNION ALL SELECT 'conciliações', COUNT(*) FROM public.cc_reconciliation_allocations WHERE family_id IN (SELECT id FROM alvo);
-- Importante: arquivos físicos no Supabase Storage não são inventariados aqui.
-- Nunca use DELETE/TRUNCATE nem exclusão em cascata com base apenas neste resumo.
