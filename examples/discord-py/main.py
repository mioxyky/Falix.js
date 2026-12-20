import os
import discord

class ExampleClient(discord.Client):
    async def on_ready(self):
        print(f"Connecté en tant que {self.user}")

client = ExampleClient(intents=discord.Intents.default())
client.run(os.environ["DISCORD_TOKEN"])
