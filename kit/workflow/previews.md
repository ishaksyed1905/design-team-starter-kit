# Setting up private previews

The project lead does this once. It takes a Cloudflare account and permission to change this project's settings on GitHub.

**Use a company Cloudflare account.** The key made in step 3 can edit every site on its account, and anyone who can change this project could misuse it.

1. Create the preview site. It stays closed until it has a password.

   ```bash
   (cd workflow/preview && npm ci && npx wrangler login && mkdir -p dist && npx wrangler deploy)
   ```

2. Choose the preview password. Make it long, because nothing limits how often someone can guess. Do this before the first pull request, because previews keep the password they were made with.

   ```bash
   (cd workflow/preview && npx wrangler preview base-config secret put SITE_PASSWORD)
   ```

3. In Cloudflare, create an API token from the "Edit Cloudflare Workers" template. Limit it to this account and give it an expiry date. Copy only the key itself, not the example command shown with it. Save it, and your account ID, on GitHub:

   ```bash
   gh secret set CLOUDFLARE_API_TOKEN
   ```

   ```bash
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```

4. On GitHub, turn on "Automatically delete head branches". If the plan allows it, also protect `__MAIN__`: require a pull request, one approval, and the `checks` job. With a required approval, the rule about merging small changes after half a working day no longer applies, so take it out of [guide.md](guide.md).

**Changing the password:** repeat step 2, then close and reopen every open pull request, because existing previews keep the old password. Check one with the old password afterwards. To remove a preview yourself, use its pull request number:

```bash
(cd workflow/preview && npx wrangler preview delete --name pr-12)
```

**What people can see:** everything in the built site. For a project without a build step, that means every file of the site saved in git, except notes (`.md`), hidden files and this folder.
