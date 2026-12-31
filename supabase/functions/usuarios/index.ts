// Convida e remove pessoas (só administradores ativos) e recebe a senha de quem abre um convite.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const resp = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

const aleatorio = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
const resumo = async (t: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const adm = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
      auth: { persistSession: false },
    });
    const c = await req.json();

    // Quem abre o convite ainda não tem login: o código do link é a credencial
    if (c.acao === "ver_convite" || c.acao === "aceitar_convite") {
      const invalido = () => resp({ erro: "Este convite não vale mais. Peça um novo ao administrador." }, 410);
      if (!/^[0-9a-f]{64}$/.test(String(c.codigo))) return invalido();
      const { data: v } = await adm.from("convites").select("user_id,expira_em").eq("codigo_sha256", await resumo(c.codigo)).maybeSingle();
      if (!v || new Date(v.expira_em) < new Date()) return invalido();
      const { data: p } = await adm.from("perfis").select("nome,email,ativo").eq("user_id", v.user_id).maybeSingle();
      if (!p || !p.ativo) return invalido();
      if (c.acao === "ver_convite") return resp({ nome: p.nome, email: p.email });
      const senha = String(c.senha || "");
      if (senha.length < 10 || senha.length > 72) return resp({ erro: "Use de 10 a 72 caracteres." }, 400);
      const { error } = await adm.auth.admin.updateUserById(v.user_id, { password: senha });
      if (error) return resp({ erro: "Senha não aceita: " + error.message }, 400);
      const { error: e1 } = await adm.from("perfis").update({ trocar_senha: false }).eq("user_id", v.user_id);
      if (e1) return resp({ erro: "Não foi possível concluir. Tente de novo." }, 500);
      await adm.from("convites").delete().eq("user_id", v.user_id);
      return resp({ email: p.email });
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer /i, "");
    const { data: quem } = await adm.auth.getUser(token);
    if (!quem?.user) return resp({ erro: "Sessão inválida" }, 401);
    const { data: eu } = await adm.from("perfis").select("papel,ativo,trocar_senha").eq("user_id", quem.user.id).maybeSingle();
    if (!eu || !eu.ativo || eu.trocar_senha || eu.papel !== "admin") return resp({ erro: "Somente administrador" }, 403);

    const convidar = async (user_id: string) => {
      const codigo = aleatorio();
      const { error } = await adm.from("convites").upsert({
        user_id, codigo_sha256: await resumo(codigo), expira_em: new Date(Date.now() + 7 * 864e5).toISOString(),
      });
      if (error) throw error;
      return codigo;
    };
    if (c.acao === "criar") {
      const email = String(c.email || "").trim().toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) return resp({ erro: "E-mail inválido" }, 400);
      if (!["admin", "editor", "leitor"].includes(c.papel)) return resp({ erro: "Papel inválido" }, 400);
      // Senha aleatória que ninguém conhece: o acesso só abre pelo convite
      const { data, error } = await adm.auth.admin.createUser({ email, password: aleatorio(), email_confirm: true });
      if (error) return resp({ erro: error.message }, 400);
      const { error: e2 } = await adm.from("perfis").insert({
        user_id: data.user.id, email, nome: String(c.nome || "").trim(), papel: c.papel,
        equipe_id: c.equipe_id || null,
      });
      if (e2) {
        await adm.auth.admin.deleteUser(data.user.id);
        return resp({ erro: e2.message }, 400);
      }
      return resp({ codigo: await convidar(data.user.id) });
    }
    if (c.acao === "convidar" || c.acao === "remover") {
      if (c.user_id === quem.user.id) return resp({ erro: "Não é possível fazer isso no próprio usuário" }, 400);
      const { data: alvo } = await adm.from("perfis").select("user_id").eq("user_id", c.user_id).maybeSingle();
      if (!alvo) return resp({ erro: "Pessoa não encontrada" }, 404);
      if (c.acao === "remover") {
        const { error } = await adm.auth.admin.deleteUser(alvo.user_id);
        return error ? resp({ erro: error.message }, 400) : resp({ ok: true });
      }
      // bloqueia antes de trocar: sessões antigas perdem o acesso imediatamente
      const { error: e1 } = await adm.from("perfis").update({ trocar_senha: true }).eq("user_id", alvo.user_id);
      if (e1) return resp({ erro: e1.message }, 400);
      const { error } = await adm.auth.admin.updateUserById(alvo.user_id, { password: aleatorio() });
      return error ? resp({ erro: error.message }, 400) : resp({ codigo: await convidar(alvo.user_id) });
    }
    return resp({ erro: "Ação desconhecida" }, 400);
  } catch (_e) {
    return resp({ erro: "Falha interna" }, 500);
  }
});
