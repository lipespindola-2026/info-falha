# Informação de Falha – Motor, Transmissão e Diferencial

Formulário de **Info de Falha – Manutenção Automotiva** para celular:

- 📋 Coleta: data/horário, frente de serviço, frota, modelo, horímetro, nº da OS, componente, descrição, atividade no momento da quebra, suspeita da causa, ação imediata e responsável.
- ⏱️ Foto do horímetro do equipamento (opcional), em destaque no PDF ao lado do valor.
- 📸 Fotos (câmera ou galeria) dentro do PDF e vídeos como anexo do e-mail.
- ✉️ Envio por e-mail com **texto + PDF + Excel (.xlsx)**; lista de destinatários editável e salva no aparelho.
- 🕘 **Histórico salvo na memória do celular** (funciona sem internet): buscar, abrir/editar, gerar PDF ou Excel, reenviar e excluir.
- 📊 Exportar o histórico inteiro (ou o resultado da busca) em **.xlsx**, baixar ou enviar por e-mail.
- 📶 Funciona offline depois do primeiro acesso.

O projeto gera **duas formas de app** pelo GitHub, automaticamente:

| Forma | Onde fica | Como instalar |
|---|---|---|
| Site instalável (PWA) | GitHub Pages | Abrir o link no Chrome → menu ⋮ → **Adicionar à tela inicial / Instalar app** |
| APK Android | Aba **Releases** do repositório | Baixar o `.apk` no celular e instalar (permitir "fontes desconhecidas") |

---

## 1. Subir para o GitHub (funciona pelo celular)

1. Crie um repositório **público** chamado `info-falha` (sem README).
2. **Add file → Create new file**. No nome digite `.github/workflows/app.yml`, cole o conteúdo do arquivo `app.yml` e clique em **Commit changes**.
3. **Add file → Upload files** e envie o arquivo **info-falha-github.zip** (o zip inteiro, sem descompactar). Commit.
4. **Settings → Pages → Source: GitHub Actions.**
5. **Actions → Gerar app (site + APK) → Run workflow.**

O GitHub descompacta o zip, publica o site e gera o APK (5–8 min).

- Site: `https://SEU-USUARIO.github.io/info-falha/`
- APK: aba **Code → Releases** → `InfoDeFalha-vN.apk`

## 2. Atualizações

Envie um novo zip (ou edite arquivos em `www/`): o workflow roda sozinho e gera site e APK novos.
Se enviou um zip e nada aconteceu, rode **Actions → Gerar app → Run workflow**.

## 3. Se der erro

Em **Actions**, abra a execução com ❌, clique na etapa vermelha e copie as últimas linhas do erro.

## 4. Envio automático de e-mail (recomendado)

Sem configurar nada, o app abre o Gmail/Outlook do celular com o PDF, o Excel, o texto e os destinatários prontos.
Para o e-mail sair **sozinho** ao tocar em Enviar:

1. Acesse <https://script.google.com> → **Novo projeto**.
2. Cole o conteúdo de `apps-script/Codigo-envio-email.gs` e troque a `CHAVE` por uma senha sua. Salve.
3. **Implantar → Nova implantação → App da Web** — *Executar como:* **Eu** — *Quem pode acessar:* **Qualquer pessoa**.
4. Autorize o Gmail, copie o link que termina em `/exec`.
5. No app, toque em **⚙️**, cole o link e a chave → **Testar conexão** → **Salvar**.

Os e-mails saem da conta Google que publicou o script (limite diário ≈100 destinatários em conta gratuita; ≈1.500 no Google Workspace). Anexos somados até ~18 MB.

## Estrutura

```
www/                  App (HTML, CSS, JS) — é o que vai para o site e para o APK
  index.html
  app.js              Lógica: formulário, histórico (IndexedDB), PDF, Excel, envio
  styles.css
  sw.js               Funcionamento offline
  manifest.webmanifest
  lib/                jsPDF e SheetJS (embutidos, não dependem de internet)
  img/                Logo e ícones
assets/logo.png       Base para ícones e tela de abertura do APK
apps-script/          Script do Google para envio automático de e-mail
capacitor.config.json Configuração do APK (Capacitor)
.github/workflows/    app.yml: descompacta, publica o site e gera o APK
```

## Observações

- O histórico fica **só no aparelho** (no navegador/app). Limpar os dados do navegador ou desinstalar o APK apaga o histórico — exporte o .xlsx periodicamente.
- Site e APK têm históricos separados (cada um guarda o seu).
- Para mudar textos ou campos, edite `www/index.html` e `www/app.js` e faça commit: site e APK são atualizados automaticamente.
