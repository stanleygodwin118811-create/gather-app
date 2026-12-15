# Connect Gather to Supabase

Gather can run in local demo mode without a project. In that mode, videos are saved in the current browser's IndexedDB and are not shared with other visitors; demo messages and stories are stored only in that browser. To share real accounts, posts, stories, messages, comments and threaded replies, likes, reposts, saved posts, profile photos, and cover photos between visitors—and receive live updates without refreshing:

1. Create a Supabase project at [supabase.com](https://supabase.com).
2. In the Supabase SQL Editor, run the contents of `supabase-schema.sql`.
3. In **Project Settings → API**, copy the Project URL and the public anon/publishable key.
4. Put those two values in `supabase-config.js` as `url` and `anonKey`.
5. For local testing, set the Site URL to `http://127.0.0.1:8765` and add it to the allowed redirect URLs. When publishing, change the Site URL to your GitHub Pages URL and keep both URLs in the allowed redirect URLs.
6. Publish the files to GitHub Pages, then open the Pages URL and create an account.

If you already ran the original schema, run `supabase-profile-fields.sql`, `supabase-profile-privacy.sql`, `supabase-communities.sql`, `supabase-social-features.sql`, `supabase-post-retention.sql`, `supabase-video-posts.sql`, `supabase-messaging.sql`, and `supabase-stories.sql` in the SQL Editor before deploying the updated app. These migrations enable profile editing and per-field privacy, Pages & Groups, threaded replies, reposts, Archive/Bin retention, video uploads, private one-to-one messaging, and stories. For a new project, `supabase-schema.sql` includes these features. Messages are visible only to their sender and recipient; message sending and read-state updates are restricted by database policies. Stories accept photos or short videos with optional captions and become inaccessible automatically after 24 hours. Story media uses a private Storage bucket and signed URLs that expire with the story. Bio, home location, and state/region can each be shown or hidden on a profile. Birth month/day and birth year have separate visibility controls. Hidden values are stored in the RLS-protected private profile table and are not returned to other members by the profile API. Email stays private. Existing bio and location values remain public by default to preserve current behavior; birthday components remain private by default. On upgrade, the previous birthday visibility setting is copied to both new birthday controls. Names and photos continue to identify posts. Pages are visible to signed-in Gather members, and Groups are open for them to join. A Page's creator can assign admins to followers; a Group's creator can assign admins or moderators to members. Admins can edit community details.

Posts moved to Archive or Bin are retained for 30 days, then a Supabase Cron job permanently removes them and their related comments, likes, and saves. The retention migration enables `pg_cron` and schedules the purge hourly.

If posting or reposting reports that `posts.repost_of` is missing, run `supabase-social-features.sql` in the SQL Editor for the same project URL configured in `supabase-config.js`, then reload the app. That migration adds the column and refreshes the API schema cache.

The **Settings & privacy** hub is available from the sidebar or account menu. Password changes use Supabase Auth; theme, reduced-motion, and notification preferences are saved in the current browser. Browser alerts require a signed-in Supabase account, browser permission, and Realtime, and currently notify about new posts from other members. Local-demo password changes affect only that browser's demo account.

The public anon/publishable key is expected in a browser app. Never put a service-role/secret key, database password, or other server secret in this repository. Row-level security in the supplied schema restricts profile, post, comment, like, save, community creation, membership, and photo changes to authenticated users and owners.

Share opens the device share sheet or copies a direct post link. Reposts appear in the feed with the original author credited. Cover photos and post media use the public `post-photos` Storage bucket so other members can view them. Post videos must be MP4 or WebM, no larger than 50 MB or 60 seconds; the app validates these limits before upload. Anyone who obtains a media URL can view it, so don't upload sensitive photos or videos.

Email confirmation may be enabled by default in Supabase. If enabled, new users need to confirm the message Supabase sends before they can sign in. Configure SMTP in Supabase before launch if you need reliable email delivery.

For production, also configure rate limits, backups, moderation/reporting, and your privacy/terms pages. The supplied setup is a starter backend, not a full production trust-and-safety system.


## Story music (The Rights Foundry)

The optional story-music picker uses The Rights Foundry's licensed catalogue. Keep its API token server-side:

1. In Supabase **Edge Functions → Secrets**, add `RIGHTS_FOUNDRY_API_TOKEN` with your private API token.
2. Deploy `supabase/functions/music-catalog/index.ts` as an Edge Function named `music-catalog`. Keep JWT verification enabled so only signed-in Gather members can call it.
3. Run `supabase-story-music.sql` in the Supabase SQL Editor after `supabase-stories.sql`.
4. Publish the updated frontend files.

Catalogue searches and story sync licences consume Rights Foundry credits. Gather displays the current search and sync rates and asks for confirmation before either chargeable action. Preview audio is for auditioning only; when a member shares a story with music, Gather requests a sync licence, downloads the licensed WAV master, and stores it in the private story bucket. Story music is kept private and expires with the story. The licence covers use within Gather; exporting or sharing the resulting music-bearing story outside Gather requires the provider's separate Export Sync permission and is not enabled by this integration.
