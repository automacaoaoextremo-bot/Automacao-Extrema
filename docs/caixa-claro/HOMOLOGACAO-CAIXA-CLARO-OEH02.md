# Caixa Claro — OeH02 | Ajustes 03 | Instalação, homologação e publicação

**Pacote:** `caixa-claro-v2-oeh02-ajustes-03-patch.zip`  
**Branch:** `feature/caixa-claro-silvamattano-v2`  
**Origem dos fontes:** `caixa-claro-v2-oeh02-fontes-20261217-201216.zip`  
**HEAD da coleta:** `bab5d3948d43249136de4d236741c8bf1a8359b7`  
**Aviso:** a coleta registrou UMA alteração local; o instalador compara hashes dos arquivos-alvo para preservar essa versão. O script NÃO executa alterações de banco nem publica nada.

## 1. O que está pronto e o que ainda está pendente

| Requisito OeH02 | Entrega neste pacote | Situação |
|---|---|---|
| 1. CTA logo após título, página compacta | CTA movido logo após a frase terminada em “caixa”, com espaçamentos reduzidos; conferir altura em cada aparelho | Código implementado, visual a homologar |
| 2. Pop-ups centralizados e Fechar destacado | Modal centralizado também no celular; Fechar com fundo verde escuro | Código implementado |
| 3. Terceiro cartão | Novo título **Suas finanças em um só lugar**; mantém conteúdo explicativo anterior | Código implementado |
| 4. Texto final | Texto solicitado aplicado literalmente | Código implementado |
| 5. Cabeçalho após login | Sem “SilvaMattano”, Início, Dúvidas?, Meu acesso; Sair ao lado do cumprimento; linha da Automação Extrema abaixo | Código implementado |
| 6. Contas e cartões por documento | Cadastro assistido: leitura de sugestões de TXT/CSV; XLSX BTG pode sugerir titular; PDF e foto são referência para digitação e revisão | **PARCIAL** |
| 6. Importação do extrato | Importação BTG XLSX exige titular previamente cadastrado e conferido; bloqueia períodos sobrepostos | **PARCIAL** |
| 6. PDF, foto e demais bancos/cartões | **Não há OCR nem leitura automática de faturas ou extratos desses formatos nesta atualização.** Não marcar como homologado | **PENDENTE** |
| 6. Limpeza da base de teste | **Não realizada**. Incluído diagnóstico somente leitura, sem DELETE/TRUNCATE | **PENDENTE DE APROVAÇÃO E BACKUP** |

### Limites importantes

- O reconhecimento de titular compara o texto do XLSX BTG com o nome previamente cadastrado (acentos e espaços normalizados). Isto **não prova titularidade bancária**. O formato BTG atual não disponibiliza neste parser um número de conta que possa ser conferido automaticamente. Antes de importar, o usuário precisa confirmar expressamente que a conta selecionada é a mesma do arquivo.
- Extratos sobrepostos são bloqueados intencionalmente: o hash de lançamentos da V1 ainda depende da posição da linha. Não tente contornar essa proteção. O tratamento robusto de deduplicação ficará para a próxima etapa.
- No cadastro, apenas os quatro dígitos finais podem ser informados. Não digite números completos de contas/cartões, senhas, tokens ou credenciais em formulários/documentos enviados.
- PDF e foto são aceitos somente como referência visual local durante o cadastro; **não ocorre OCR, upload ou importação automática**.
- A migration nova é **aditiva** à `cc_accounts`. Não deve ser confundida com a migration antiga de V1, que criou dados iniciais de piloto e não deve ser reaplicada manualmente.

## 2. Preparar o PowerShell

Abra um PowerShell no Windows:

```powershell
$Scripts  = 'C:\Users\lacos\Documents\scripts'
$Zips     = 'C:\Users\lacos\Documents\zips'
$Worktree = 'C:\Users\lacos\Documents\GitHub\automacao-extrema-caixa-claro-v2'
$PatchZip = Join-Path $Zips 'caixa-claro-v2-oeh02-ajustes-03-patch.zip'
$Installer = Join-Path $Scripts 'Instalar-Caixa-Claro-V2-OEH02-Ajustes-03.ps1'
New-Item -ItemType Directory -Force -Path $Scripts,$Zips | Out-Null
```

Salve o ZIP em `$Zips` e o instalador `.ps1` em `$Scripts`. O `.txt` enviado junto possui o código integral do instalador e pode ser salvo como `.ps1` no Bloco de Notas, UTF-8, tipo Todos os arquivos.

## 3. Validar a worktree e proteger alterações anteriores

```powershell
git -C $Worktree status -sb
git -C $Worktree branch --show-current
git -C $Worktree rev-parse HEAD
git -C $Worktree worktree list
```

Confirme branch `feature/caixa-claro-silvamattano-v2`. **Não** execute `git reset --hard`, `git clean -fd`, force push nem merge na main. A coleta original indica uma alteração local; o instalador verifica cada arquivo a ser substituído por SHA-256.

## 4. Simular e instalar

**Simulação obrigatória, sem escrita:**

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass `
  -File $Installer -RepoRoot $Worktree -PatchZip $PatchZip -DryRun
```

Se um arquivo estiver diferente, pare e anexe o arquivo atual ou o diff para conciliação. Não desative a validação.

**Instalação real, depois da simulação aprovada:**

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass `
  -File $Installer -RepoRoot $Worktree -PatchZip $PatchZip
```

O instalador guarda cópias dos arquivos substituídos em `$Zips\backups-caixa-claro-oeh02` e exibe o caminho do backup. Ele não altera o banco de dados, não faz commit, não envia arquivos ao GitHub e não executa deploy.

## 5. Testes locais, sem acesso a dados de produção

Requer Node.js **24.x** (conforme `package.json`):

```powershell
Set-Location $Worktree
node --version
npm --version
npm ci
npm run lint
npx tsc --noEmit
node --test tests/caixa-claro-landing-v2-02.test.mjs
node --test tests/caixa-claro-v2-period.test.mjs
node --test tests/caixa-claro-oeh02.test.mjs
npm run build
git diff --check
```

Se `npm ci`, lint, TypeScript ou build falhar, **interrompa a publicação** e corrija as falhas antes de continuar. O ZIP parcial analisado não continha todas as dependências; o build completo não foi executado aqui. Os **13 testes** fornecidos e a checagem de sintaxe TS/TSX passaram no ambiente de preparação (Node 22 com type stripping; fora da configuração exigida para build).

## 6. Preparar Supabase isolado de homologação

1. Configure ambiente **staging** com Supabase separado da produção, variáveis e usuários fictícios.
2. Verifique que a migration V1 já foi aplicada **somente uma vez** conforme o histórico do Supabase. **Nunca reaplique o arquivo original de seed sobre um banco real.**
3. Faça snapshot/backup de staging e aplique **somente** a migration nova `supabase/migrations/20261217195000_caixa_claro_account_identity_v2.sql` na ferramenta gerenciada de migrations ou SQL Editor **do staging**, após revisão. Esta migration acrescenta `holder_name`, `account_suffix` e `card_suffix`.
4. Verifique se `cc_accounts` contém as novas colunas e se as políticas RLS permanecem efetivas. Se houver falha, não prossiga.
5. A importação existente BTG XLSX não funciona em conta antiga sem `holder_name`. Na interface `Movimentos e contas`, revise a conta real e salve o titular antes de tentar importar. Não invente titular para contornar validação.
6. Use `npm run dev` com **variáveis de staging**. Não copie a `SUPABASE_SERVICE_ROLE_KEY` de produção para estação de testes; essa chave é somente servidor e precisa de proteção.

### Diagnóstico dos dados piloto, sem exclusão

O arquivo `docs/caixa-claro/DIAGNOSTICO-RESET-OEH02.sql` faz SOMENTE SELECT dos registros ligados à família `silvamattano`; não altera qualquer dado. Execute somente após conferir projeto e permissões do banco. Ele **não** demonstra quais registros são “de teste” ou que podem ser excluídos. Se a família real compartilha o Supabase com outras soluções, não execute exclusões genéricas.

Qualquer reset futuro exige: inventário com IDs e tabelas, aprovação explícita da família para excluir dados específicos, backup restaurável dos dados e documentos no Storage, teste de restauração, script transacional com filtro `family_id` e verificação após a execução. **Não limpar autenticação/membros/famílias por padrão.** O reset fica fora desta entrega.

## 7. Roteiro de homologação (ambiente de teste)

### Interface — H01 a H07
- [ ] H01: desktop e celular, botão “Quero cadastrar” imediatamente após o título terminado em “caixa”.
- [ ] H02: três cartões sem descrições exibidas fora dos modais. “Suas finanças em um só lugar” substituiu “Serviços atendidos” apenas no título.
- [ ] H03: cada modal abre centralizado, o fundo escurece, o botão verde “Fechar” está no canto superior direito e tecla Esc fecha.
- [ ] H04: rodapé da vitrine tem EXATAMENTE “As projeções dependem da qualidade dos dados. O Caixa Claro não movimenta dinheiro.”
- [ ] H05: no painel autenticado, primeira linha contém logo, “Olá, [nome]”, Sair; segunda linha a marca Automação Extrema e chamada. Não mostra “SilvaMattano”, Início, Dúvidas? ou Meu acesso.
- [ ] H06: cabeçalho de duas linhas é o mesmo em todos os modais internos e não exige rolagem horizontal. Em telas muito baixas pode ocorrer rolagem vertical: documentar se ultrapassar a altura.
- [ ] H07: Entrar e Sair funcionam; usuário não autorizado não vê dados; demais componentes RMC não foram alterados.

### Contas e cartões — H08 a H13
- [ ] H08: abrir Cadastros → Movimentos e contas; TXT de teste sugere banco/titular/final da conta; conferir dados antes de salvar.
- [ ] H09: XLSX BTG válido sugere titular; não cria transações nesta etapa. Arquivo de outra instituição não é interpretado automaticamente.
- [ ] H10: selecionar PDF ou imagem exibe aviso **sem OCR**; preencher manualmente. Nenhum documento é enviado ao servidor pelo cadastro assistido.
- [ ] H11: cartão de crédito pode ser cadastrado com 4 dígitos finais; não é adicionado ao saldo em caixa; recusar identificadores com formato inválido.
- [ ] H12: sem nome do titular, cadastro é bloqueado; confirmação de revisão do documento é exigida quando há um arquivo selecionado.
- [ ] H13: conta já existente pode ter nome do titular preenchido após conferência, sem modificar os demais dados; a RLS precisa garantir acesso familiar correto.

### Importação BTG e regressão — H14 a H22
- [ ] H14: importar XLSX BTG quando banco da conta não é BTG: bloqueado.
- [ ] H15: importar XLSX BTG sem titular no cadastro: bloqueado.
- [ ] H16: importar XLSX BTG com titular diferente do cadastro: bloqueado.
- [ ] H17: importar XLSX BTG com titular igual e confirmação humana positiva: importa apenas movimentos fictícios esperados, com balanço correto.
- [ ] H18: repetir mesmo XLSX ou usar períodos sobrepostos: bloqueado, sem lançamento duplicado.
- [ ] H19: importar extrato antigo não altera saldo mais recente; testar importação isolada fora de sobreposição.
- [ ] H20: membro de outra família não consegue consultar/cadastrar/alterar contas e importações do piloto; validar RLS em staging.
- [ ] H21: rendas, PIX ponte, projeções, documentos privados, convite e filtros permanecem funcionais; verificar pelo menos um caso de cada.
- [ ] H22: screenshot em celular e desktop; nenhuma alteração inesperada nas outras soluções da Automação Extrema.

### Bloqueadores expressos de produção

- Não publicar se houver falhas no `npm run lint`, `npx tsc --noEmit`, testes ou `npm run build`.
- Não publicar se a migration estiver ausente do banco de destino: as queries de `cc_accounts` passarão a solicitar colunas novas.
- Não publicar como “importação universal pronta”: PDF/foto e cartão de crédito ainda não têm leitura automática de lançamentos.
- Não publicar o reset dos registros financeiros: **nenhum reset foi feito, escrito ou autorizado neste pacote**.
- Não publicar se a homologação identificar risco de acesso cruzado entre famílias, duplicidade, saldos incorretos ou conciliação financeira incorreta.

## 8. Commit e Preview, após aprovação local

```powershell
Set-Location $Worktree
git status --short
git diff --check
# Adicione somente os arquivos de Caixa Claro listados no MANIFESTO do patch.
git add -- src/components/caixa-claro/caixa-claro-landing.tsx `
  src/components/caixa-claro/caixa-claro-modal.tsx `
  src/components/caixa-claro/caixa-claro-header.tsx `
  src/components/caixa-claro/caixa-claro-dashboard.tsx `
  src/lib/caixa-claro.ts `
  src/lib/caixa-claro-account-identity.ts `
  supabase/migrations/20261217195000_caixa_claro_account_identity_v2.sql `
  tests/caixa-claro-landing-v2-02.test.mjs `
  tests/caixa-claro-oeh02.test.mjs `
  docs/caixa-claro/HOMOLOGACAO-CAIXA-CLARO-OEH02.md `
  docs/caixa-claro/DIAGNOSTICO-RESET-OEH02.sql

git diff --cached --check
git diff --cached --stat
git commit -m "feat(caixa-claro): ajustes OEH02 de interface e cadastro assistido"
```

Se houver outras alterações locais, **não inclua** arquivos inesperados no commit. Preserve-as separadamente. Depois atualize referências:

```powershell
git fetch origin --prune
git log --oneline HEAD..origin/main
git log --oneline origin/main..HEAD
```

Se `main` avançou, integre as alterações cuidadosamente **na branch V2** após preservar o trabalho local (`git merge origin/main`), resolva conflitos e **repita todos os testes**. Não faça `git reset --hard`, `git push --force` nem merge direto em `main`.

```powershell
git push -u origin feature/caixa-claro-silvamattano-v2
```

Abra um PR `feature/caixa-claro-silvamattano-v2` → `main`. Revise o diff do PR **completo**, porque a V2 inclui mudanças anteriores à atualização OEH02. Use Preview Vercel com variáveis de **staging**, não com credenciais de produção, e repita H01–H22.

## 9. Publicação em produção — CONDICIONAL

A V2 **não está automaticamente aprovada** por instalar o ZIP. Se o objetivo é entregar todos os itens do OeH02, **aguarde as evoluções de OCR/PDF/faturas e reset controlado antes do release integral**. Opcionalmente, pode ser aprovado um release parcial de interface/cadastro assistido com limitações documentadas.

Somente com homologação e aprovação explícita de escopo:
1. Fazer backup recuperável do Supabase de produção, confirmar RLS e consultar o histórico das migrations.
2. Aplicar a migration **aditiva** `20261217195000...sql` ao projeto de produção correto **antes de ativar o código que seleciona as novas colunas**, em janela coordenada. Não executar a migration antiga de V1 novamente e não executar SQL de reset.
3. Aguardar confirmação da aplicação das colunas e execução de query de leitura não destrutiva.
4. Aprovar e mesclar PR para `main` no GitHub, verificando o commit efetivamente publicado.
5. No Vercel, verificar `Production Ready`, SHA e domínio `www.automacaoextrema.com`; realizar smoke test da vitrine, login, visualização e cadastro com usuário autorizado, sem dados reais no teste inicial.
6. Se houver falha de código, usar rollback de deployment no Vercel ou PR de revert. A migration aditiva pode permanecer sem impacto na V1 e **não deve ser revertida removendo colunas que possam conter dados**.
7. Registrar responsável, data, versão, evidências e pendências.

## 10. Status desta entrega

- Arquivos alterados entregues em patch com proteção por hash SHA-256 e backup.
- Testes de sintaxe TS/TSX sem erros nos arquivos alterados; 13 testes automatizados aprovados no ambiente disponível.
- `npm ci --offline` **não concluiu** (dependências não disponíveis em cache e Node 22 em vez de 24). Portanto, lint, `tsc` completo, build Next.js, testes reais Supabase, Vercel e publicação **não foram executados**.
- Nenhum dado pessoal, senha, token, extrato ou fatura está incluído no patch.
