import { defineConfig, envField } from 'astro/config';
import netlify from '@astrojs/netlify';

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * sanitize-html (which cleans blog and equipment descriptions) is an older
 * CommonJS package that require()s htmlparser2 and friends, which are now ES
 * modules only. Netlify's function runtime refuses a require() of an ES module
 * (ERR_REQUIRE_ESM), so every page rendered on demand failed with a 500.
 *
 * The fix is to bundle sanitize-html and everything it depends on into the
 * site's own code at build time. It has to be the whole tree: anything left out
 * is loaded with a run-time require() that Netlify's packager cannot see, so it
 * is not shipped and the function fails with "Cannot find module".
 * The tree is read from node_modules, so it stays right when packages change.
 * Only for `astro build`: the dev server runs them as they are, and breaks if
 * asked to bundle them.
 */
function dependencyTree(root) {
  const names = new Set();
  const seen = new Set();
  const visit = (name, fromDir) => {
    for (let dir = fromDir; ; dir = dirname(dir)) {
      const manifest = join(dir, 'node_modules', name, 'package.json');
      if (existsSync(manifest)) {
        if (seen.has(manifest)) return;
        seen.add(manifest);
        names.add(name);
        const deps = JSON.parse(readFileSync(manifest, 'utf8')).dependencies ?? {};
        for (const dep of Object.keys(deps)) visit(dep, dirname(manifest));
        return;
      }
      if (dirname(dir) === dir) throw new Error(`bundleSanitizer: cannot find ${name}`);
    }
  };
  visit(root, dirname(fileURLToPath(import.meta.url)));
  return [...names];
}

function bundleSanitizer() {
  return {
    name: 'bundle-sanitizer-for-netlify',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command !== 'build') return;
        updateConfig({ vite: { ssr: { noExternal: dependencyTree('sanitize-html') } } });
      },
    },
  };
}

// Every public page opts out of prerendering with `export const prerender = false`
// and is rendered on demand (then cached for a minute at Netlify's edge): the
// catalogue, blog, sitemap.xml and rss.xml because they read from Supabase, and
// the fixed pages (about, contact, areas list, legal, 404) because the header menu
// lists the hire categories. An edit in the admin is live without a rebuild.
// Only the editor pages under /admin are prerendered.
export default defineConfig({
  // Provisional: the old domain is being recovered. Change here and in src/config/site.ts.
  site: 'https://hoddesdonplant.co.uk',
  output: 'static',
  adapter: netlify({
    // No Netlify Edge Functions are used, so skip their local emulator in `npm run dev`.
    devFeatures: { environmentVariables: false, images: true, edgeFunctions: false },
  }),
  trailingSlash: 'never',
  build: { format: 'file' },

  integrations: [bundleSanitizer()],

  // Server-only settings for enquiry emails (Resend) and saving enquiries. They are
  // read at request time by src/pages/api/enquiry.ts and never reach the browser.
  // All three are optional so the site still builds and runs without them: the
  // forms then send visitors to a "please call us" page instead of failing silently.
  env: {
    schema: {
      RESEND_API_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      ENQUIRY_TO_EMAIL: envField.string({ context: 'server', access: 'secret', optional: true }),
      ENQUIRY_FROM_EMAIL: envField.string({ context: 'server', access: 'secret', optional: true }),
      // A Supabase secret key, used only by the form handler to save each enquiry
      // for the Enquiries section of the editor. Optional: without it, or before the
      // enquiries table exists, enquiries are emailed but not saved.
      SUPABASE_SECRET_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
    },
  },
});
