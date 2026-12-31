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
      const novidade = !base[caminho] || base[caminho].versao !== linha.versao;
      if (caminho === 'v2/state' && novidade) dados.savedTs = Date.now() + 1;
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

    function doc(caminho) {
      return {
        id: caminho.split('/').pop(),
        async get() {
          const linha = await ler(caminho);
          if (linha) base[caminho] = { dados: linha.dados, versao: linha.versao };
          else delete base[caminho];
          return foto(caminho, linha ? linha.dados : undefined);
        },
        set(valor) {
          const dados = copia(valor);
          ultimoSet[caminho] = Date.now();
          pendentes++; avisar();
          const vez = (filas[caminho] || Promise.resolve()).catch(() => {}).then(() => gravar(caminho, dados));
          filas[caminho] = vez;
          return vez.then(uniu => {
            falhou = false;
            if (uniu) entregar(caminho);
          }, e => { falhou = true; throw e; }).finally(() => { pendentes--; avisar(); });
        },
        async delete() {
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
        if (c && ouvintes[c]) entregar(c);
      })
      .subscribe(s => {
        // Reconectou depois de uma queda: confere o que mudou nesse intervalo
        if (s === 'SUBSCRIBED') Object.keys(ouvintes).forEach(c => entregar(c));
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
