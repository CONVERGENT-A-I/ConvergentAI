/**
 * Dev-only entry for driving Website Ailana with `lk agent debugger` / `lk agent console`.
 *
 *   lk agent debugger start src/website-ailana/debug-entry.ts -- --env-file=.env
 *
 * Console rooms are not named "website-ailana-*", so the shared entry (src/agent.ts) would start
 * the CTA flow. This entry always starts the website concierge, with every external call
 * (calendar, email, SIP alerts, lead store) on the simulation stand-ins and no avatar.
 * Not used in production and not registered as a worker.
 */
import 'dotenv/config';
import { fileURLToPath } from 'node:url';
import { type JobContext, ServerOptions, cli, defineAgent } from '@livekit/agents';
import { activateWebsiteSimulationForTests } from './sim-mocks.js';
import { runWebsiteAilanaSession } from './agent.js';

// No room to show video in console mode
process.env.LEMONSLICE_API_KEY = '';

export default defineAgent({
  async entry(ctx: JobContext) {
    activateWebsiteSimulationForTests(JSON.parse(process.env.WEBSITE_DEBUG_USERDATA || '{}'));
    return runWebsiteAilanaSession(ctx);
  },
});

const argv1 = process.argv[1] ?? '';
if (argv1.endsWith('debug-entry.ts') || argv1.endsWith('debug-entry.js')) {
  cli.runApp(new ServerOptions({ agent: fileURLToPath(import.meta.url), agentName: 'website-ailana-debug' }));
}
