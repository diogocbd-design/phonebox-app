# PhoneBox (app para Windows)

App de bandeja que junta, num lugar só:

- **Painel do [PhoneBox](https://github.com/ersinkoc/phonebox)** numa janela própria (e no celular, por USB ou Wi-Fi);
- **Tarefas do Google** no painel (por uma ponte no Google Apps Script);
- **Baterias** de mouse, teclado e fone sem fio no painel e na barra de tarefas, pelo [BatteryHub](https://github.com/krisgfx9/Wireless-Device-Battery-Monitor);
- **Deck de botões flutuante** (atalhos, textos, apps, sites, mídia), com importação de perfis do Stream Deck.

Abre junto com o Windows e deixa **um ícone só** na bandeja.

## Instalar

Baixe o `PhoneBox-Setup-x.y.z.exe` em **Releases** e rode. O arquivo não tem assinatura digital, então o Windows pode mostrar "O Windows protegeu o computador": clique em **Mais informações → Executar assim mesmo**.

### Tarefas do Google (opcional)

Cada pessoa precisa da própria ponte, porque ela lê as tarefas da sua conta. Siga as instruções no topo de [`docs/ponte-tarefas.gs`](docs/ponte-tarefas.gs) e depois cole o link e a chave em **ícone da bandeja → Tarefas do Google → Configurar link…**.

## Gerar o instalador

Requisitos: Node.js 20+, e para recompilar o agente, o .NET SDK 10.

```powershell
npm install
```

1. **Agente do PhoneBox (sem ícone próprio):** baixe o código da tag `v0.10.3` de ersinkoc/phonebox, aplique o patch e publique:
   ```powershell
   node tools/patch-agent.js <pasta-do-codigo>/agent/PhoneBox.Agent
   dotnet publish <pasta-do-codigo>/agent/PhoneBox.Agent -c Release -f net10.0-windows10.0.19041.0 -r win-x64 --self-contained true -p:PublishSingleFile=true -o vendor/phonebox/agent
   ```
   Depois crie `vendor/phonebox/agent/phonebox-app-build.txt` com um texto de versão (ex.: `0.10.3-notray-1`). Quando esse texto muda, o app reinstala o agente.
2. **BatteryHub:** copie `BatteryHub.exe` e `headsetcontrol.exe` da versão 1.1.0 para `vendor/batteryhub/`.
3. Gere o instalador:
   ```powershell
   npx electron-builder --win nsis --config.directories.output=release
   ```

Dica: gere a partir de uma pasta no disco C:. Pastas sincronizadas (Google Drive, OneDrive) costumam quebrar o `node_modules`.

## Créditos e licenças

- PhoneBox, de Ersin KOÇ — MIT ([vendor/phonebox/LICENSE-PhoneBox.txt](vendor/phonebox/LICENSE-PhoneBox.txt)). O agente vai recompilado com a opção `--no-tray` ([NOTICE](vendor/phonebox/NOTICE-modificacoes.txt)).
- BatteryHub, de krisgfx9 — GPL-3.0 ([vendor/batteryhub/LICENSE.txt](vendor/batteryhub/LICENSE.txt)), sem modificações.
- Ícone: [assets/CREDITOS.txt](assets/CREDITOS.txt).
