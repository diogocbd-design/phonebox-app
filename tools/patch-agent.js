// Aplica a opção --no-tray ao agente do PhoneBox (Program.cs e UpdateService.cs)
const fs = require('fs');
const d = process.argv[2];

let p = fs.readFileSync(d + '/Program.cs', 'utf8');
const a = 'builder.Services.AddHostedService<Tray>();';
if (!p.includes('--no-tray')) {
  if (!p.includes(a)) throw new Error('ponto do Tray não encontrado');
  p = p.replace(a,
    '// app PhoneBox: com --no-tray o icone fica por conta do app que abre o agente\n' +
    'if (!args.Contains("--no-tray")) builder.Services.AddHostedService<Tray>();\n' +
    'UpdateService.ManagedByHost = args.Contains("--no-tray");');
  fs.writeFileSync(d + '/Program.cs', p);
}

let u = fs.readFileSync(d + '/UpdateService.cs', 'utf8');
if (!u.includes('ManagedByHost')) {
  const b = /if \(cfg\.Get\(\)\.Updates\.Auto\) await ApplyAsync\(/;
  if (!b.test(u)) throw new Error('ponto do update não encontrado');
  u = u.replace(b, 'if (cfg.Get().Updates.Auto && !ManagedByHost) await ApplyAsync(');
  u = u.replace(/(public sealed class UpdateService\([^)]*\) : BackgroundService\s*\{)/,
    '$1\n    /// <summary>No app PhoneBox (sem icone) quem cuida das atualizacoes e o app.</summary>\n    public static bool ManagedByHost;\n');
  if (!u.includes('public static bool ManagedByHost')) throw new Error('campo não inserido');
  fs.writeFileSync(d + '/UpdateService.cs', u);
}
console.log('patch ok');
