# Caixa Claro — V2 | Instalação, homologação e publicação

**Origem:** fontes recebidos em `caixa-claro-silvamattano-v2-fontes-20261213-201718.zip`.
**Branch exigida na instalação:** `feature/caixa-claro-silvamattano-v2`.
**Commit original das fontes:** `2af5f64f23cda5b4ae13f7959116d778e8f74863`.

## 1. O que esta entrega altera

- Landing page pública neutra, com comunicação orientada a benefícios e tópicos em pop-up.
- Login sem identificação da família antes da autenticação; exibição/ocultação de senha, recuperação e definição de nova senha por link.
- Novo painel em `/solucoes/caixa-claro/painel`, preservando redirect da URL legada `.../silvamattano`.
- Cabeçalho padronizado com identidade da Automação Extrema e identificação familiar após login.
- Resumo compacto com botão **Cadastros**, **Saldo em caixa**, botões **Receitas**, **Despesas**, **Projeções**, **Outras informações**.
- Filtro de período (mês atual, anterior, últimos 3/12 meses e datas personalizadas), aplicável a receitas/despesas.
- Escolha de análise familiar/individual, com filtros de rendas e transações atribuídas à pessoa.
- Pop-up de cadastros com consulta de pessoas, contas, caminho para cadastrar contas/rendas e convite administrativo.
- API de convites com verificação server-side de JWT, vínculo com owner/admin e uso da service role somente no servidor.
- Guarda na importação de XLSX BTG: conta de instituição BTG já cadastrada; arquivo reconhecido com titular; saldo obtido da data mais recente registrada, evitando substituição por extrato antigo.
- Testes unitários para filtros de período e datas.

## 2. Pontos que ainda exigem atenção / NÃO homologados

- O código foi validado por inspeção e checagem de sintaxe TS/TSX; **não foi possível executar o build Next.js completo neste ambiente porque o ZIP não contém o repositório inteiro nem `node_modules`**.
- Os arquivos de configuração de produção/Supabase, cadastro das famílias, e-mails de convite, domínio e quotas não foram verificados em tempo real.
- **Convites dependem de** `SUPABASE_SERVICE_ROLE_KEY` exclusivamente no servidor, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `CAIXA_CLARO_SITE_URL` (obrigatória, sem fallback de produção) e URLs de redirecionamento liberadas no Supabase. Teste apenas em staging com dados fictícios antes de liberar em produção.
- O painel individual não rateia lançamentos compartilhados ou sem `member_id`; a atribuição de saldo por proprietário da conta pode não representar dinheiro exclusivamente individual. Confirme essa regra com os usuários antes de considerar o filtro confiável.
- O parser do extrato BTG mantém o algoritmo anterior de hash; **deduplicação entre períodos sobrepostos com mudança de posição no XLSX não foi corrigida nesta entrega**. Não importe extratos reais sobrepostos até validar/ajustar essa regra.
- Conciliação, travas contra superalocação, edição de históricos e permissões RLS de membros seguem a implementação V1. **Esses assuntos são bloqueadores de produção se a homologação encontrar divergências ou acesso indevido.**
- Importação de extratos de bancos que não sejam BTG XLSX ainda não está implementada.
- A escolha familiar/individual é filtro de visualização, **não** cria uma nova família independente nem altera os direitos de acesso do banco. Criação de novas famílias/tenants exige fluxo específico posterior.
- O fluxo de convites não vincula automaticamente endereços que já têm conta no Supabase. Isso exige processo administrativo de vínculo com prova de identidade.
- Os links de convite e recuperação usam `?modo=convite` e `?modo=recuperacao`. Cadastre o destino `/solucoes/caixa-claro/login` (incluindo parâmetros) nas Redirect URLs autorizadas do Supabase. Se o primeiro acesso não permitir definir senha, interrompa publicação.
- A projeção pode contar duas vezes uma renda cadastrada também como entrada na agenda. Compare com uma planilha de referência.

## 3. Pré-requisitos

- Worktree Git completa para a branch V2 (não apenas o ZIP de 39 fontes).
- `git.exe` no PATH do PowerShell, Node 24.x, npm e acesso ao repositório GitHub.
- Aplicação da migration original da V1 no ambiente-alvo, se ainda não aplicada, **após backup e revisão**. Esta entrega V2 NÃO inclui migration nova.
- Banco de homologação isolado/sem dados pessoais e respectivos usuários autenticados.
- Credenciais em `.env.local` ignorado pelo Git; nunca compartilhar service role, extratos nem holerites.

## 4. Instalar mudanças em worktree

1. Confirme no PowerShell `git -C $Worktree status --short` vazio e branch `feature/caixa-claro-silvamattano-v2`.
2. Execute `Instalar-Caixa-Claro-V2.ps1 -RepoRoot $Worktree -PatchZip $PatchZip -DryRun`.
3. Se todas as verificações de origem e hash passarem, execute sem `-DryRun`.
4. Não rode migrations nem publicações nessa etapa.
5. `Set-Location $Worktree`, `npm ci`, `npm run lint`, `npx tsc --noEmit`, `node --test tests/caixa-claro-v2-period.test.mjs`, `npm run build`.
6. Só avance depois de corrigir qualquer erro. Faça `npm run dev`, teste com staging e usuário controlado.

## 5. Roteiro de homologação (ambiente de teste)

- H01: landing aberta sem nome de família; links e modais; navegação no celular sem rolagem horizontal.
- H02: login aberto sem identificação de clientes, show/hide senha, e-mail inválido, login inválido e recuperação de senha.
- H03: cada usuário é associado à família correta somente após login; URL legada redireciona para `/painel`.
- H04: cabeçalho responsivo, logo Automação Extrema, Início, Dúvidas?, Meu acesso e Sair.
- H05: Cadastros abre pop-up; modo Família / Individual; seleção de membro; indicação clara da regra de movimentos sem `member_id`.
- H06: alterar período (mês atual/anterior/3/12 meses/personalizado), abrir Receitas e Despesas e confrontar os valores com relatório independente.
- H07: Projeções abre pop-up, 30/60/90 dias; conciliar com planilha manual sem duplicidade de renda prevista/agenda.
- H08: Outras informações abre pop-up com movimentos, rendas, conciliação, agenda, documentos, análises.
- H09: cadastrar conta BTG em staging e importar XLSX BTG fictício válido. Conta de outra instituição deve ser bloqueada; arquivo inválido também.
- H10: importar extrato velho após mais recente; o saldo final não pode retroceder. Reimportação e arquivos sobrepostos com dados fictícios precisam de avaliação de duplicidade.
- H11: cadastrar renda e conciliar transferência PIX sem dupla contagem; conferir parcial/total e que uma renda não possa ser superalocada. Se houver falhas, interromper produção.
- H12: proprietário/administrador convida novo membro no staging; membro comum recebe 403 em chamada forjada; verificar e-mail, vínculo e senha.
- H13: usuário não vinculado ou inativo não acessa dados nem convites; testar RLS e acesso cruzado entre famílias.
- H14: documentos privados, upload e bloqueio de acesso alheio; não usar PDFs pessoais no staging.
- H15: testes desktop/celular/tablet, regressão das soluções da Automação Extrema e auditabilidade de acesso.

## 6. Publicação (somente depois da homologação assinada)

1. `git status --short` e `git diff --check` sem problemas.
2. `git add` apenas arquivos da V2; `git commit -m "feat(caixa-claro): painel e experiencia v2"`.
3. `git fetch origin --prune` e verificar se `origin/main` foi integrado; se não, mesclar `origin/main` na V2 e repetir testes.
4. `git push -u origin feature/caixa-claro-silvamattano-v2`.
5. Abrir PR da V2 para `main`, revisar diffs e verificar Preview Vercel; executar H01–H15 no Preview com ambiente staging.
6. Somente após aprovado, fazer merge do PR para `main`, aguardar `Production Ready`, conferir SHA do deployment e smoke tests.
7. Em falha, usar rollback Vercel para deployment anterior ou PR de revert, sem executar deleções de dados.

**Não publique nem execute os scripts `.REDACTED.sql`**: foram anonimizados para a análise e não são migrations executáveis.
