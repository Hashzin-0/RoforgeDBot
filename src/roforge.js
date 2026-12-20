import { ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } from 'discord.js';

export function parseArguments(value) {
  const args = JSON.parse(value || '{}');
  if (!args || Array.isArray(args) || typeof args !== 'object' || JSON.stringify(args).length > 100000) {
    throw new Error('Informe um objeto JSON válido.');
  }
  return args;
}
export function confirmationRow(code) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) throw new Error('Código inválido.');
  return new ActionRowBuilder().addComponents(new ButtonBuilder()
    .setCustomId('rf:confirm:' + code).setLabel('Confirmar operação').setStyle(ButtonStyle.Primary));
}
export function resultPayload(value) {
  const block = value?.content?.[0]?.text;
  if (typeof block === 'string') {
    let decoded;
    try { decoded = JSON.parse(block); } catch { /* raw engine export */ }
    if (decoded && ['rbxmx', 'luau'].includes(decoded.format) && typeof decoded.content === 'string') {
      return { content: 'Arquivo exportado.', files: [new AttachmentBuilder(Buffer.from(decoded.content),
        { name: decoded.format === 'luau' ? 'roforge-ui.lua' : 'roforge-ui.rbxmx' })], allowedMentions: { parse: [] } };
    }
  }
  const json = JSON.stringify(value, null, 2);
  if (json.length <= 1750) return { content: '​' + json, allowedMentions: { parse: [] } };
  return { content: 'Resultado em anexo.', files: [new AttachmentBuilder(Buffer.from(json), { name: 'roforge-result.json' })],
    allowedMentions: { parse: [] } };
}
export async function sendConfirmation(user, pending, args = {}) {
  await user.send({ files: [new AttachmentBuilder(Buffer.from(JSON.stringify(args, null, 2)), { name: 'argumentos.json' })], content: 'O Gui solicitou a operação Roforge **' + pending.name +
    '**. Confirme somente se você solicitou esta alteração. O pedido expira em 2 minutos.',
    components: [confirmationRow(pending.code)], allowedMentions: { parse: [] } });
}
export async function prepareTool(bridge, discordId, name, args) {
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) throw new Error('Nome de ferramenta inválido.');
  return bridge('tool_prepare', { discordId, name, args: parseArguments(JSON.stringify(args ?? {})) });
}
export function findTools(tools, query = '') {
  const q = query.toLowerCase().trim();
  return tools.filter(t => !q || (t.name + ' ' + t.description).toLowerCase().includes(q));
}

export async function readArgumentsAttachment(attachment, fetchImpl = fetch) {
  const url = new URL(attachment.url);
  if (url.protocol !== 'https:' || !['cdn.discordapp.com', 'media.discordapp.net'].includes(url.hostname) ||
      attachment.size > 100000) throw new Error('Anexo inválido ou grande demais.');
  const response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error('Não foi possível ler o anexo.');
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 100000) { await reader.cancel(); throw new Error('Anexo grande demais.'); }
    chunks.push(Buffer.from(value));
  }
  return parseArguments(Buffer.concat(chunks).toString('utf8'));
}

// Only public engine contracts and catalog discovery may be sent to the model.
export function modelMayReadTool(name, args = {}) {
  if (['discover', 'describe', 'search', 'workspace_projects', 'workspace_project_inspect'].includes(name)) return true;
  return name === 'execute' && /^ui\.(schema|motion)\.(2d|3d)$/.test(String(args.capability ?? ''));
}
