# Website Ailana resources

Files Ailana can share with visitors. The list lives in
`backend/src/website-ailana/content-catalog.ts`; folder names and file names follow
`AilanaNewUI/TrainingDocs/NewData/architecture/resource-catalog-schema.md`.

To publish a resource:

1. Put the file here at the path given by its `url` in the catalog, for example
   `general/platform-overview.pdf` for CTN-02.
2. In `content-catalog.ts`, change that resource's `status` from `'placeholder'` to `'available'`.

Until then Ailana tells visitors that a document on the topic is coming soon. She never offers
to send a placeholder. Published resources go out as links in the visitor's summary email.

Folders: `general/`, `cuso/`, `credit-union/`, `media/` (videos) and `whitepapers/`.
