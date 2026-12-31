# Website Ailana resources

Files Ailana can share with visitors. The list lives in
`backend/src/website-ailana/content-catalog.ts`; folder names and file names follow
`AilanaNewUI/TrainingDocs/NewData/architecture/resource-catalog-schema.md`.

To publish a resource:

1. Put the file here at the path given by its `url` in the catalog, for example
   `general/platform-overview.pdf` for CTN-02.
2. In `content-catalog.ts`, change that resource's `status` from `'placeholder'` to `'available'`.

Until then Ailana tells visitors that a document on the topic is coming soon, and the resources
panel shows it as "Coming soon". She never offers or emails a placeholder.

A published resource can be opened from the panel (View) or emailed as a link (Email to me /
Send all to my email, to an address the visitor types). Published resources also go out as links
in the visitor's summary email.

Published now (31 Dec 2026): CTN-01 to CTN-06 in `general/` (CTN-01 is the Phygital whitepaper).

Folders: `general/`, `cuso/`, `credit-union/`, `media/` (videos) and `whitepapers/`.
