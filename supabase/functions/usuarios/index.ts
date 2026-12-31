// Cria, redefine a senha e remove pessoas. Só responde a administradores ativos.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

function senhaProvisoria() {
  const abc = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let s = "";
  while (s.length < 14) {
    const b = crypto.getRandomValues(new Uint8Array(1))[0];
    if (b < 216) s += abc[b % 54]; // 216 = 4 x 54, sem viés
  }
  return s + "-7a";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer /i, "");
    const { data: quem } = await adm.auth.getUser(token);
    if (!quem?.user) return resp({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("perfis").select("papel,ativo,trocar_senha").eq("user_id", quem.user.id).maybeSingle();
    if (!eu || !eu.ativo || eu.trocar_senha || eu.papel !== "admin") return resp({ erro: "Somente administrador" }, 403);

    const c = await req.json();
    if (c.acao === "criar") {
      const email = String(c.email || "").trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return resp({ erro: "E-mail inválido" }, 400);
      if (!["admin", "editor", "leitor"].includes(c.papel)) return resp({ erro: "Papel inválido" }, 400);
      const senha = senhaProvisoria();
      const { data, error } = await adm.auth.admin.createUser({ email, password: senha, email_confirm: true });
      if (error) return resp({ erro: error.message }, 400);
      const { error: e2 } = await adm.from("perfis").insert({
        user_id: data.user.id, email, nome: String(c.nome || "").trim(), papel: c.papel,
      });
      if (e2) {
        await adm.auth.admin.deleteUser(data.user.id);
        return resp({ erro: e2.message }, 400);
      }
      return resp({ senha });
    }
    if (c.acao === "redefinir" || c.acao === "remover") {
      if (c.user_id === quem.user.id) return resp({ erro: "Não é possível fazer isso no próprio usuário" }, 400);
      const { data: alvo } = await adm.from("perfis").select("user_id").eq("user_id", c.user_id).maybeSingle();
      if (!alvo) return resp({ erro: "Pessoa não encontrada" }, 404);
      if (c.acao === "remover") {
        const { error } = await adm.auth.admin.deleteUser(alvo.user_id);
        return error ? resp({ erro: error.message }, 400) : resp({ ok: true });
      }
      const senha = senhaProvisoria();
      // bloqueia antes de trocar: sessões antigas perdem o acesso imediatamente
      const { error: e1 } = await adm.from("perfis").update({ trocar_senha: true }).eq("user_id", alvo.user_id);
      if (e1) return resp({ erro: e1.message }, 400);
      const { error } = await adm.auth.admin.updateUserById(alvo.user_id, { password: senha });
      return error ? resp({ erro: error.message }, 400) : resp({ senha });
    }
    return resp({ erro: "Ação desconhecida" }, 400);
  } catch (_e) {
    return resp({ erro: "Falha interna" }, 500);
  }
});
