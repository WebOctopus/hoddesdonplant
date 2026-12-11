import { defineConfig, envField } from 'astro/config';
import netlify from '@astrojs/netlify';

/**
 * sanitize-html (which cleans blog and equipment descriptions) is an older
 * CommonJS package that require()s htmlparser2 and escape-string-regexp, which
 * are now ES modules only, as are htmlparser2's own dom* and entities packages.
 * Netlify's function runtime refuses a require() of an ES module
 * (ERR_REQUIRE_ESM), so every page rendered on demand failed with a 500.
 * Bundling them into the site's own code at build time removes those run-time
 * require() calls. Only for `astro build`: the dev server runs them as they are,
 * and breaks if asked to bundle them. Re-check if sanitize-html is upgraded.
 */
function bundleSanitizer() {
  return {
    name: 'bundle-sanitizer-for-netlify',
    hooks: {
      'astro:config:setup': ({ command, updateConfig }) => {
        if (command !== 'build') return;
        updateConfig({
          vite: {
            ssr: {
              noExternal: [
                'sanitize-html',
                'htmlparser2',
                'escape-string-regexp',
                'domhandler',
                'domutils',
                'dom-serializer',
                'domelementtype',
                'entities',
              ],
            },
          },
        });
      },
    },
  };
}

// Pages with fixed content (about, contact, areas list, legal) are prerendered.
// Anything that reads from Supabase (home, hire catalogue, area pages, blog,
// sitemap.xml, rss.xml) opts out with `export const prerender = false` and is
// rendered on demand, so an edit in the admin is live without a rebuild.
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

  // Server-only settings for sending enquiry emails through Resend. They are
  // read at request time by src/pages/api/enquiry.ts and never reach the browser.
  // All three are optional so the site still builds and runs without them: the
  // forms then send visitors to a "please call us" page instead of failing silently.
  env: {
    schema: {
      RESEND_API_KEY: envField.string({ context: 'server', access: 'secret', optional: true }),
      ENQUIRY_TO_EMAIL: envField.string({ context: 'server', access: 'secret', optional: true }),
      ENQUIRY_FROM_EMAIL: envField.string({ context: 'server', access: 'secret', optional: true }),
    },
  },
});
