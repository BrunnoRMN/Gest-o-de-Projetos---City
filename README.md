# Gestão de Projetos: dashboards com login

Site estático (GitHub Pages) + Supabase (login, banco e permissões).

**Nenhum dado de obra fica neste repositório.** O HTML dos dashboards e os dados ficam no Supabase e só são entregues a quem fez login e está liberado. Não envie para cá backups, HTML de dashboards nem chaves "secret".

| Pasta | Conteúdo |
|---|---|
| `site/` | Tela de login, menu, administração e `ponte.js`, que liga os dashboards ao banco |
| `supabase/migrations/` | Tabelas, permissões (RLS), histórico e funções de backup |
| `supabase/functions/usuarios/` | Convite, criação de senha e remoção de pessoas (só administrador) |
| `backup/Codigo.gs` | Google Apps Script: backup semanal no Drive e no e-mail |
| `testes/` | Testes do banco e das telas contra o Supabase local |

## Papéis e equipes
- **Leitor:** vê o Controle de Entregas, só nas obras da sua equipe.
- **Editor:** também altera essas obras. Obra nova criada por ele entra na equipe dele.
- **Administrador:** vê todas as obras, os cronogramas e a Administração; cria equipes, escolhe as obras de cada uma e exclui obras.

A separação é feita no banco (RLS): cada obra é um documento `obra/<id>`, e o banco só entrega a cada pessoa as obras da equipe dela. A `ponte.js` remonta para o painel o documento único que ele espera.

## Convites
Cada pessoa entra por um convite: um link com código de uso único, válido por 7 dias, em que ela cria a própria senha. No banco fica só o resumo (SHA-256) do código. **Novo convite** também serve para quem esqueceu a senha.

## Publicação
Cada envio para `main` publica o site com uma versão nova (`versao.txt`). A tela confere a versão ao abrir e se recarrega sozinha; se já estiver em uso, mostra um aviso com o botão de atualizar.

## Visão externa
Uma página por obra em `visao-externa/?obra=<código>`, aberta sem login e só para leitura. O navegador de quem edita o painel a regrava após cada salvamento (`externas.js`), e o Gantt vem do cronograma vinculado. Os links ficam no menu Visão Externa.

## Backup semanal
1. No sistema: Administração > Backup > **Gerar chave do backup semanal**.
2. Em script.google.com, crie um projeto e cole `backup/Codigo.gs`.
3. Configurações do projeto > Propriedades do script: `SUPABASE_URL`, `SUPABASE_CHAVE` (as mesmas de `site/config.js`) e `BACKUP_CHAVE`.
4. Execute `instalar` e autorize. Roda toda segunda, entre 7h e 8h, e avisa por e-mail se falhar.

Para restaurar: Administração > Backup > **Restaurar de um arquivo**, com o `.json`.
