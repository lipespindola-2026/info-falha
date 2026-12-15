/**
 * Informação de Falha – Motor, Transmissão e Diferencial
 * Script de envio de e-mail (Google Apps Script)
 * Envia o texto + anexos (PDF, Excel .xlsx e vídeos) para os destinatários do app.
 *
 * COMO PUBLICAR:
 * 1. Acesse https://script.google.com  →  Novo projeto.
 * 2. Apague o conteúdo e cole este código inteiro. Salve.
 * 3. Troque a CHAVE abaixo por uma senha sua (a mesma vai no ⚙️ do app).
 * 4. Implantar → Nova implantação → Tipo: "App da Web".
 *      Executar como: "Eu"
 *      Quem pode acessar: "Qualquer pessoa"
 * 5. Autorize o acesso ao Gmail quando o Google pedir.
 * 6. Copie o link que termina em /exec e cole no ⚙️ do app.
 *
 * Os e-mails saem da conta Google que publicou o script.
 * Limite diário do Google: ~100 destinatários (conta gratuita)
 * ou ~1.500 (Google Workspace).
 */

var CHAVE = 'TROQUE-ESTA-CHAVE';
var NOME_REMETENTE = 'Info de Falha – Manutenção Automotiva';

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);

    if (CHAVE && d.token !== CHAVE) {
      return resposta({ ok: false, erro: 'Chave de acesso inválida. Confira no ⚙️ do app.' });
    }

    if (d.ping) {
      return resposta({ ok: true, cota: MailApp.getRemainingDailyQuota() });
    }

    var para = (d.to || []).filter(function (x) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x); });
    if (!para.length) return resposta({ ok: false, erro: 'Nenhum destinatário válido.' });

    var anexos = [];
    if (d.pdf && d.pdf.data) {
      anexos.push(Utilities.newBlob(Utilities.base64Decode(d.pdf.data), 'application/pdf', d.pdf.name));
    }
    (d.anexos || []).forEach(function (a) {
      anexos.push(Utilities.newBlob(Utilities.base64Decode(a.data), a.mime, a.name));
    });

    MailApp.sendEmail({
      to: para.join(','),
      subject: d.subject || 'Info de Falha',
      body: d.text || '',
      htmlBody: d.html || undefined,
      attachments: anexos,
      name: NOME_REMETENTE
    });

    return resposta({ ok: true, enviados: para.length });
  } catch (err) {
    return resposta({ ok: false, erro: String(err && err.message || err) });
  }
}

function doGet() {
  return resposta({ ok: true, info: 'Serviço de envio ativo. Use o app para enviar.' });
}

function resposta(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
