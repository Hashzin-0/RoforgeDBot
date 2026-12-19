import { REST, Routes } from 'discord.js';
import { command } from './commands.js';

export async function registerGuildCommands(config) {
  const rest = new REST({ version: '10' }).setToken(config.token);
  await rest.post(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: command.toJSON() });
}
