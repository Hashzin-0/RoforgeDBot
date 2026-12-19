import { readConfig } from './config.js';
import { registerGuildCommands } from './registration.js';

try {
  await registerGuildCommands(readConfig(process.env, 'register'));
  console.log('Comando /gui registrado no servidor de teste.');
} catch {
  console.error('Falha no registro. Confira token, Application ID, Guild ID e permissões.');
  process.exitCode = 1;
}
