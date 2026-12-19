import { REST, Routes } from 'discord.js';
import { readConfig } from './config.js';
import { command } from './commands.js';

try {
  const config = readConfig(process.env, 'register');
  const rest = new REST({ version: '10' }).setToken(config.token);
  // Upsert only this command, preserving other commands in the application.
  await rest.post(Routes.applicationGuildCommands(config.clientId, config.guildId), { body: command.toJSON() });
  console.log('Comando /gui registrado no servidor de teste.');
} catch (error) {
  console.error('Falha no registro:', error.message);
  process.exitCode = 1;
}
