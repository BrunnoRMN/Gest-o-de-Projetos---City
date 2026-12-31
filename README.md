# Gestão de Projetos: dashboards com login

Site estático (GitHub Pages) + Supabase (login, banco e permissões).

**Nenhum dado de obra fica neste repositório.** O HTML dos dashboards e os dados ficam no Supabase e só são entregues a quem fez login e está liberado. Não envie para cá backups, HTML de dashboards nem chaves "secret".

| Pasta | Conteúdo |
|---|---|
| `site/` | Tela de login, menu, administração e `ponte.js`, que liga os dashboards ao banco |
| `supabase/migrations/` | Tabelas, permissões (RLS), histórico e funções de backup |
| `supabase/functions/usuarios/` | Criação, nova senha e remoção de pessoas (só administrador) |
| `backup/Codigo.gs` | Google Apps Script: backup semanal no Drive e no e-mail |
| `testes/` | Testes do banco e das telas contra o Supabase local |

## Papéis
- **Leitor:** só vê.
- **Editor:** altera os dados do controle de entregas.
- **Administrador:** também gerencia pessoas, dashboards, backup e histórico.

## Backup semanal
1. No sistema: Administração > Backup > **Gerar chave do backup semanal**.
2. Em script.google.com, crie um projeto e cole `backup/Codigo.gs`.
3. Configurações do projeto > Propriedades do script: `SUPABASE_URL`, `SUPABASE_CHAVE` (as mesmas de `site/config.js`) e `BACKUP_CHAVE`.
4. Execute `instalar` e autorize. Roda toda segunda, entre 7h e 8h, e avisa por e-mail se falhar.

Para restaurar: Administração > Backup > **Restaurar de um arquivo**, com o `.json`.
