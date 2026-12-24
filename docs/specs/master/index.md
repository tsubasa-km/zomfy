# Master

* [One Master instead of bots](overview.md) - in progress (changes 1-3 built): Zomfy's bots become one Master per person, a secretary that never creates projects, hands work to helper threads in existing projects and reports what comes back, after the coordinator of Claude's redesigned Projects
* [The Master's connector (Zomfy Relay Worker)](connector.md) - the Cloudflare Worker and Durable Object each person deploys to receive source events, check Who can ask, queue deliveries and post replies
* [Running Zomfy Relay on your own machine](self-host.md) - the same Relay Worker on local workerd with durable storage, behind a Cloudflare Tunnel or Tailscale Funnel, started with `bun run relay:local`
* [The connector contract](contract.md) - the versioned messages between the daemon and Zomfy Relay, in packages/relay-contract; the Master is its one bot
* [The Master in the daemon](daemon.md) - the Master's record and home, deliveries to chats and turns, replies, questions and approvals, schedules and triggers
* [The Master in the desktop app](desktop.md) - Settings → Master, the Master's conversation as a page beside the sidebar, Needs you, and `@master` from any chat

# Sources

* [Sources](sources/) - one spec per place the Master can be asked from
