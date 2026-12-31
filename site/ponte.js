// Ponte: oferece aos dashboards a mesma interface que eles usavam no Claude
// (claude.use('user') e claude.use('db')), gravando no Supabase. Assim o HTML original roda sem alteração.
(function () {
  const igual = (a, b) => JSON.stringify(ordenar(a)) === JSON.stringify(ordenar(b));
  function ordenar(v) {
    if (Array.isArray(v)) return v.map(ordenar);
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, ordenar(v[k])]));
    return v;
  }
  const objeto = v => v && typeof v === 'object' && !Array.isArray(v);

  // Une as alterações de duas pessoas: fica o que cada uma mudou em relação à base.
  // Se as duas mudaram o mesmo campo, vale quem salvou por último (o anterior fica no histórico).
  function unir(base, meu, outro) {
    if (igual(meu, outro) || igual(base, outro)) return meu;
    if (igual(base, meu)) return outro;
    if (objeto(base) && objeto(meu) && objeto(outro)) {
      const r = {};
      for (const k of new Set([...Object.keys(outro), ...Object.keys(meu)])) {
        const v = unir(base[k], meu[k], outro[k]);
        if (v !== undefined) r[k] = v;
      }
      return r;
    }
    if (Array.isArray(base) && Array.isArray(meu) && Array.isArray(outro)
        && base.length === meu.length && base.length === outro.length) {
      return meu.map((v, i) => unir(base[i], v, outro[i]));
    }
    return meu;
  }

  function criarPonte(sb, perfil, aoMudarEstado) {
    const base = {};      // o que o dashboard conhece: caminho -> {dados, versao}
    const ouvintes = {};  // caminho -> Set(fn)
    const filas = {};     // uma gravação por vez em cada documento
    const ultimoSet = {}, espera = {};
    let pendentes = 0, falhou = false, encerrada = false;
    const copia = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
    const foto = (id, dados) => ({ id, exists: dados !== undefined, data: () => copia(dados) });
    const avisar = () => aoMudarEstado && aoMudarEstado({ pendentes, falhou });
    const erro = (code, message) => Object.assign(new Error(message || code), { code });

    async function ler(caminho) {
      const { data, error } = await sb.from('documentos').select('dados,versao').eq('caminho', caminho).maybeSingle();
      if (error) throw erro('unavailable', error.message);
      return data;
    }

    async function entregar(caminho, inicial) {
      if (encerrada || !ouvintes[caminho]) return;
      // O painel ignora avisos por 60 s após o próprio salvamento; esperamos para ele não perder nada.
      const falta = (ultimoSet[caminho] || 0) + 61000 - Date.now();
      if (!inicial && falta > 0) {
        clearTimeout(espera[caminho]);
        espera[caminho] = setTimeout(() => entregar(caminho), falta);
        return;
      }
      await (filas[caminho] || Promise.resolve()).catch(() => {});
      const antes = ultimoSet[caminho];
      const linha = await ler(caminho).catch(() => null);
      if (encerrada) return;
      // O painel salvou enquanto líamos: esta leitura já não vale
      if (antes !== ultimoSet[caminho]) return entregar(caminho);
      if (!linha) { if (inicial) ouvintes[caminho]?.forEach(f => f(foto(caminho, undefined))); return; }
      if (!inicial && base[caminho] && base[caminho].versao === linha.versao) return;
      const dados = copia(linha.dados);
      base[caminho] = { dados: linha.dados, versao: linha.versao };
      ouvintes[caminho]?.forEach(f => { try { f(foto(caminho, dados)); } catch (e) { console.error(e); } });
    }

    async function gravar(caminho, dados) {
      let enviar = dados, versao = base[caminho] ? base[caminho].versao : 0;
      const conhecida = base[caminho] ? base[caminho].dados : undefined;
      let falhas = 0, uniu = false;
      for (let volta = 0; volta < 12; volta++) {
        const { data, error } = await sb.rpc('salvar_documento', { p_caminho: caminho, p_dados: enviar, p_versao: versao });
        if (error) {
          if (error.code === '42501') throw erro('not_writer', 'Sem permissão para editar');
          if (++falhas >= 4) throw erro('unavailable', error.message);
          await new Promise(r => setTimeout(r, 700 * 2 ** falhas));
          continue;
        }
        const r = data[0];
        // Obra excluída pelo administrador enquanto esta tela estava aberta: não recria
        if (!r.ok && r.dados === null && conhecida !== undefined && caminho.startsWith('obra/')) { base[caminho] = { dados: conhecida, versao: -1 }; return true; }
        if (r.ok) {
          // A base passa a ser o que o painel tem em memória; se houve união, ele recebe o resultado depois.
          // (versão -1 força nova conferência no próximo salvamento.)
          base[caminho] = { dados, versao: uniu ? -1 : r.versao };
          return uniu;
        }
        versao = r.versao;
        if (r.dados !== null && conhecida !== undefined) { enviar = unir(conhecida, dados, r.dados); uniu = true; }
      }
      throw erro('unavailable', 'Muitas gravações simultâneas');
    }

    function enfileirar(caminho, dados, gravador, reentregar) {
      ultimoSet[caminho] = Date.now();
      pendentes++; avisar();
      const vez = (filas[caminho] || Promise.resolve()).catch(() => {}).then(() => gravador(dados));
      filas[caminho] = vez;
      return vez.then(uniu => { falhou = false; if (uniu) reentregar(); }, e => { falhou = true; throw e; })
        .finally(() => { pendentes--; avisar(); });
    }

    // ---------- v2/state ----------
    // O painel trabalha com um único objeto com todas as obras. No banco há um documento por obra,
    // e cada pessoa só recebe as da sua equipe. Aqui o objeto é montado e desmontado.
    const ESTADO = 'v2/state';
    async function lerObras() {
      const { data, error } = await sb.from('documentos').select('caminho,dados,versao').like('caminho', 'obra/%').order('ordem').order('caminho');
      if (error) throw erro('unavailable', error.message);
      return data;
    }
    function adotarObras(linhas) {
      Object.keys(base).filter(c => c.startsWith('obra/')).forEach(c => delete base[c]);
      const e = { emps: {}, updatedAt: '', savedTs: 0 };
      for (const l of linhas) {
        base[l.caminho] = { dados: l.dados, versao: l.versao };
        e.emps[l.caminho.slice(5)] = copia(l.dados.obra);
        if ((l.dados.savedTs || 0) >= e.savedTs) { e.savedTs = l.dados.savedTs || 0; e.updatedAt = l.dados.updatedAt || ''; }
      }
      return e;
    }
    const semInfo = o => { const { info, ...resto } = o || {}; return resto; }; // info tem documento próprio
    async function gravarEstado(v) {
      let uniu = false;
      for (const [id, obra] of Object.entries(v.emps)) {
        const c = 'obra/' + id;
        if (base[c] && igual(semInfo(base[c].dados.obra), semInfo(obra))) continue;
        if (await gravar(c, { obra, updatedAt: v.updatedAt, savedTs: v.savedTs })) uniu = true;
      }
      if (perfil.papel === 'admin') {
        for (const c of Object.keys(base).filter(c => c.startsWith('obra/') && !(c.slice(5) in v.emps))) {
          const { error } = await sb.from('documentos').delete().eq('caminho', c);
          if (error) throw erro('unavailable', error.message);
          delete base[c];
        }
      }
      return uniu;
    }
    async function entregarEstado() {
      if (encerrada || !ouvintes[ESTADO] || !ouvintes[ESTADO].size) return;
      const falta = (ultimoSet[ESTADO] || 0) + 61000 - Date.now();
      clearTimeout(espera[ESTADO]);
      if (falta > 0) { espera[ESTADO] = setTimeout(entregarEstado, falta); return; }
      await (filas[ESTADO] || Promise.resolve()).catch(() => {});
      const antes = ultimoSet[ESTADO], linhas = await lerObras().catch(() => null);
      if (!linhas || encerrada) return;
      if (antes !== ultimoSet[ESTADO]) return entregarEstado();
      const conhecidas = Object.keys(base).filter(c => c.startsWith('obra/'));
      if (conhecidas.length === linhas.length && linhas.every(l => base[l.caminho] && base[l.caminho].versao === l.versao)) return;
      const e = adotarObras(linhas); e.savedTs = Date.now() + 1;
      ouvintes[ESTADO].forEach(f => { try { f(foto(ESTADO, e)); } catch (x) { console.error(x); } });
    }

    function doc(caminho) {
      if (caminho === ESTADO) return {
        id: 'state',
        get: async () => foto(ESTADO, adotarObras(await lerObras())),
        set: valor => enfileirar(ESTADO, copia(valor), gravarEstado, entregarEstado),
        delete: async () => { throw erro('invalid', 'Operação não permitida'); },
        onSnapshot(fn) {
          (ouvintes[ESTADO] = ouvintes[ESTADO] || new Set()).add(fn); entregarEstado();
          return () => ouvintes[ESTADO].delete(fn);
        },
      };
      return {
        id: caminho.split('/').pop(),
        async get() {
          const linha = await ler(caminho);
          if (linha) base[caminho] = { dados: linha.dados, versao: linha.versao };
          else delete base[caminho];
          return foto(caminho, linha ? linha.dados : undefined);
        },
        set: valor => enfileirar(caminho, copia(valor), d => gravar(caminho, d), () => entregar(caminho)),
        async delete() {
          // Imagem removida vira registro vazio: a Visão externa e as outras telas ficam sabendo
          if (caminho.startsWith('emp-img/')) return void await enfileirar(caminho, { img: '', savedAt: '' }, d => gravar(caminho, d), () => entregar(caminho));
          const { error } = await sb.from('documentos').delete().eq('caminho', caminho);
          if (error) throw erro('unavailable', error.message);
          delete base[caminho];
        },
        onSnapshot(fn) {
          (ouvintes[caminho] = ouvintes[caminho] || new Set()).add(fn);
          entregar(caminho, true);
          return () => ouvintes[caminho].delete(fn);
        },
      };
    }

    const canal = sb.channel('documentos-' + Math.random().toString(36).slice(2))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'documentos' }, m => {
        const c = (m.new && m.new.caminho) || (m.old && m.old.caminho);
        if (c && c.startsWith('obra/')) entregarEstado(); else if (c && ouvintes[c]) entregar(c);
      })
      .subscribe(s => {
        // Reconectou depois de uma queda: confere o que mudou nesse intervalo
        if (s === 'SUBSCRIBED') Object.keys(ouvintes).forEach(c => c === ESTADO ? entregarEstado() : entregar(c));
      });

    const user = {
      id: async () => perfil.nome || perfil.email,
      isOwner: () => perfil.papel === 'admin',
      canEdit: () => perfil.papel === 'admin' || perfil.papel === 'editor',
    };
    return {
      claude: { use: async n => n === 'user' ? user : n === 'db' ? { doc } : null },
      temPendencia: () => pendentes > 0 || falhou,
      async encerrar() {
        encerrada = true;
        Object.values(espera).forEach(clearTimeout);
        await sb.removeChannel(canal);
      },
    };
  }

  window.CityPonte = { criarPonte, unir };
})();
