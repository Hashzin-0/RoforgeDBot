import { Client, Events, REST, Routes } from 'discord.js';
import { once } from 'node:events';
import { command, roforgeCommand, planCommand } from './commands.js';

// Resolve the application from the token when registering outside the running bot.
export async function resolveApplicationId(token) {
  const client = new Client({ intents: [] });
  try {
    await Promise.all([
      once(client, Events.ClientReady, { signal: AbortSignal.timeout(30000) }),
      client.login(token),
    ]);
    if (!client.application?.id) throw new Error('Aplicação Discord indisponível.');
    return client.application.id;
  } finally {
    await client.destroy();
  }
}

export async function registerGuildCommands(config, applicationId) {
  const id = applicationId ?? await resolveApplicationId(config.token);
  const rest = new REST({ version: '10' }).setToken(config.token);
  for (const item of [command, roforgeCommand, planCommand]) {
    await rest.post(Routes.applicationGuildCommands(id, config.guildId), { body: item.toJSON() });
  }
}
