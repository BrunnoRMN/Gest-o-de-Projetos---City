/**
 * Backup semanal do sistema de Gestão de Projetos: salva no Google Drive e envia por e-mail.
 * Propriedades do script (Configurações do projeto > Propriedades do script):
 *   SUPABASE_URL, SUPABASE_CHAVE (publishable), BACKUP_CHAVE (gerada em Administração > Backup)
 * Depois, execute instalar() uma única vez e autorize.
 */
var PASTA = 'Backup Gestão de Projetos';
var MANTER = 26; // backups guardados no Drive (6 meses)

function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backupSemanal').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(7).create();
  // Consulta diária leve: o plano gratuito do Supabase pausa após 1 semana sem uso
  ScriptApp.newTrigger('manterAtivo').timeBased().everyDays(1).atHour(6).create();
  backupSemanal();
}

function chamar_(chave) {
  var p = PropertiesService.getScriptProperties();
  return UrlFetchApp.fetch(p.getProperty('SUPABASE_URL').replace(/\/$/, '') + '/rest/v1/rpc/backup_com_chave', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: p.getProperty('SUPABASE_CHAVE') },
    payload: JSON.stringify({ p_chave: chave }),
  });
}

function manterAtivo() { chamar_('ping'); } // chave inválida de propósito: só gera atividade no banco

function backupSemanal() {
  var eu = Session.getEffectiveUser().getEmail();
  try {
    var r = chamar_(PropertiesService.getScriptProperties().getProperty('BACKUP_CHAVE'));
    if (r.getResponseCode() !== 200) throw new Error('Servidor respondeu ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
    var texto = r.getContentText(), dados = JSON.parse(texto);
    if (dados.formato !== 'city-gestao-1' || !dados.documentos.length) throw new Error('Backup veio vazio ou em formato inesperado.');

    var nome = 'backup-gestao-' + Utilities.formatDate(new Date(), 'America/Sao_Paulo', 'yyyy-MM-dd') + '.json';
    var achadas = DriveApp.getFoldersByName(PASTA);
    var pasta = achadas.hasNext() ? achadas.next() : DriveApp.createFolder(PASTA);
    var arquivo = pasta.createFile(nome, texto, 'application/json');

    var antigos = [], it = pasta.getFiles();
    while (it.hasNext()) { var f = it.next(); if (/^backup-gestao-.*\.json$/.test(f.getName())) antigos.push(f); }
    antigos.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
    antigos.slice(MANTER).forEach(function (f) { f.setTrashed(true); });

    var zip = Utilities.zip([arquivo.getBlob()], nome.replace('.json', '.zip'));
    MailApp.sendEmail(eu, 'Backup semanal: Gestão de Projetos', dados.documentos.length + ' documentos e ' + dados.paginas.length +
      ' dashboards.\n\nCópia no Drive: ' + arquivo.getUrl() + '\n\nPara restaurar: Administração > Backup > Restaurar de um arquivo (use o .json).', { attachments: [zip] });
  } catch (e) {
    MailApp.sendEmail(eu, 'FALHOU: backup semanal da Gestão de Projetos', String(e.message || e));
    throw e;
  }
}
