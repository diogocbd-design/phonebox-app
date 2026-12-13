// "Arrumar a Área de Trabalho": separa os arquivos soltos em pastas por tipo (Imagens, Vídeos...).
// Mostra antes de mexer, só MOVE (nunca apaga), não sobrescreve nada e guarda o que fez para o Desfazer.
// Atalhos (.lnk/.url), pastas e arquivos ocultos/de sistema ficam onde estão.
const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const GRUPOS = [
  ['Imagens', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'tif', 'tiff', 'heic', 'svg', 'ico', 'avif', 'raw', 'cr2', 'nef']],
  ['Vídeos', ['mp4', 'mov', 'mkv', 'avi', 'wmv', 'webm', 'm4v', 'mts', 'flv', '3gp']],
  ['Músicas e áudios', ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wma', 'aiff']],
  ['Documentos', ['pdf', 'doc', 'docx', 'txt', 'rtf', 'odt', 'md', 'xls', 'xlsx', 'csv', 'ods', 'ppt', 'pptx', 'odp', 'epub']],
  ['Projetos de edição', ['psd', 'ai', 'prproj', 'aep', 'drp', 'fcpxml', 'xd', 'fig', 'indd', 'blend', 'sesx', 'mogrt', 'cube']],
  ['Compactados', ['zip', 'rar', '7z', 'tar', 'gz', 'iso']],
  ['Instaladores', ['exe', 'msi', 'msix', 'appx']]
];
const IGNORAR = new Set(['lnk', 'url', 'ini', 'tmp', 'crdownload', 'part', 'partial']);
const desktopDir = () => app.getPath('desktop');
const undoFile = () => path.join(app.getPath('userData'), 'area-de-trabalho-desfazer.json');

function grupoDe(nome) {
  const ext = path.extname(nome).slice(1).toLowerCase();
  if (!ext || IGNORAR.has(ext)) return null;
  for (const [g, exts] of GRUPOS) if (exts.includes(ext)) return g;
  return 'Outros arquivos';
}

/** O que seria movido, sem mexer em nada. */
function scan() {
  const dir = desktopDir();
  const grupos = {};
  let total = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isFile() || e.name.startsWith('.') || e.name.startsWith('~$')) continue;
    const g = grupoDe(e.name);
    if (!g) continue;
    (grupos[g] = grupos[g] || []).push(e.name);
    total++;
  }
  return { pasta: dir, total, grupos, podeDesfazer: fs.existsSync(undoFile()) };
}

function livre(destDir, nome) {
  let alvo = path.join(destDir, nome), i = 2;
  const ext = path.extname(nome), base = path.basename(nome, ext);
  while (fs.existsSync(alvo)) alvo = path.join(destDir, `${base} (${i++})${ext}`);
  return alvo;
}

/** Move de verdade. Devolve quantos moveu e os que não deu (arquivo aberto, por exemplo). */
function apply() {
  const dir = desktopDir(), { grupos } = scan();
  const feitos = [], erros = [], criadas = [];
  for (const [g, nomes] of Object.entries(grupos)) {
    const destDir = path.join(dir, g);
    if (!fs.existsSync(destDir)) { fs.mkdirSync(destDir); criadas.push(destDir); }
    for (const nome of nomes) {
      const de = path.join(dir, nome), para = livre(destDir, nome);
      try { fs.renameSync(de, para); feitos.push({ de, para }); }
      catch (e) { erros.push({ nome, motivo: e.code === 'EBUSY' || e.code === 'EPERM' ? 'está aberto em outro programa' : e.message }); }
    }
  }
  if (feitos.length) fs.writeFileSync(undoFile(), JSON.stringify({ quando: Date.now(), feitos, criadas }));
  return { movidos: feitos.length, erros };
}

/** Desfaz a última arrumação: devolve cada arquivo para onde estava (sem sobrescrever nada). */
function undo() {
  if (!fs.existsSync(undoFile())) return { voltaram: 0, erros: [] };
  const { feitos, criadas } = JSON.parse(fs.readFileSync(undoFile(), 'utf8'));
  let voltaram = 0; const erros = [];
  for (const { de, para } of feitos.slice().reverse()) {
    try {
      if (!fs.existsSync(para)) { erros.push({ nome: path.basename(para), motivo: 'não está mais na pasta' }); continue; }
      fs.renameSync(para, fs.existsSync(de) ? livre(path.dirname(de), path.basename(de)) : de);
      voltaram++;
    } catch (e) { erros.push({ nome: path.basename(para), motivo: e.message }); }
  }
  for (const d of criadas || []) { try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch {} } // só pastas vazias que nós criamos
  fs.unlinkSync(undoFile());
  return { voltaram, erros };
}

module.exports = { scan, apply, undo, grupoDe };
