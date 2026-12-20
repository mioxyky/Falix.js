import { Client, Events, GatewayIntentBits } from 'discord.js';

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once(Events.ClientReady, ({ user }) => console.log(`Connecté en tant que ${user.tag}`));
client.login(process.env.DISCORD_TOKEN);
