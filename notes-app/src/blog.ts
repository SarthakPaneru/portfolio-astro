import type { Fetcher } from './auth.ts';
import { checkPost, imagesIn, type BlogPost } from './blog-post.ts';
import { blogRepo, Repo, SyncError, type FileChange } from './github.ts';
import { imageId } from './image-rules.ts';
import { imageName, readImage } from './images.ts';
import { NoteStore } from './notes.ts';
import type { BlogFile, Note, NoteBlog } from './types.ts';

// The only code that makes note content public. It writes to one folder of the site's repo; pushing there makes the
// site rebuild itself.

const POSTS = 'src/content/blog/';
const IMAGES = `${POSTS}images/`;
const isPost = (path: string) => path.startsWith(POSTS) && /\.mdx?$/.test(path);

/** Every post on the site, whether or not it was published from here. */
export async function listPosts(env: Env, fetcher: Fetcher, owner: string): Promise<BlogFile[]> {
  const repo = await Repo.open(blogRepo(env), fetcher);
  const files = [...repo.files].filter(([path]) => isPost(path));
  const texts = await repo.read(files.map(([, sha]) => sha));
  const { results } = await env.DB.prepare(
    "SELECT id, blog ->> '$.slug' AS slug FROM notes WHERE owner_subject = ? AND blog IS NOT NULL AND deleted_at IS NULL",
  )
    .bind(owner)
    .all<{ id: string; slug: string }>();
  const notes = new Map(results.map((row) => [row.slug, row.id]));

  return files.map(([path, sha]) => {
    const slug = path.slice(POSTS.length).replace(/\.mdx?$/, '');
    return { slug, text: texts.get(sha)!, noteId: notes.get(slug) ?? null, isMdx: path.endsWith('.mdx') };
  });
}

/** Uploads one image ahead of `publish`. It stays invisible until a post uses it. */
export async function uploadBlogImage(env: Env, fetcher: Fetcher, owner: string, id: string): Promise<void> {
  const image = await readImage(env, owner, id);
  if (!image) throw new SyncError('An image in this note no longer exists. Remove it from the note first.');
  await (await Repo.connect(blogRepo(env), fetcher)).upload(image.data);
}

/** Publishes the note, or updates its post. `noteUpdatedAt` is the version of the note the owner previewed. */
export async function publish(
  env: Env,
  fetcher: Fetcher,
  owner: string,
  note: Note,
  post: BlogPost,
  noteUpdatedAt: number,
): Promise<Note> {
  const problem = checkPost(post);
  if (problem) throw new SyncError(problem);
  if (note.blog && note.blog.slug !== post.slug) {
    throw new SyncError('To change the address, unpublish the post first. Old links and comments will be lost.');
  }

  const repo = await Repo.open(blogRepo(env), fetcher);
  const path = `${POSTS}${post.slug}.md`;
  if (!note.blog && (repo.files.has(path) || repo.files.has(`${path}x`))) {
    throw new SyncError('Another post already uses this address. Choose a different one.');
  }

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kathmandu' });
  const publishedOn = note.blog?.publishedOn ?? today;
  const changes: FileChange[] = [{ path, content: toFile(post, publishedOn, today) }];
  for (const name of imagesIn(post.body)) {
    if (repo.files.has(IMAGES + name)) continue;
    // One missing image would stop the whole site from building.
    const image = await readImageType(env, owner, imageId(name)!);
    if (!image || imageName(image) !== name) {
      throw new SyncError('An image in this note no longer exists. Remove it from the note first.');
    }
    changes.push({ path: IMAGES + name, sha: image.id });
  }
  changes.push(...(await unusedImages(repo, path, post.body)));
  await repo.commit(`${note.blog ? 'Update' : 'Publish'} blog post: ${post.slug}`, changes);

  const { body, ...details } = post;
  const blog: NoteBlog = { ...details, publishedOn, noteUpdatedAt };
  return (await new NoteStore(env.DB, owner).setBlog(note.id, blog))!;
}

/** Removes the post from the site. The repo's public history keeps its text. */
export async function unpublish(env: Env, fetcher: Fetcher, owner: string, slug: string): Promise<void> {
  const repo = await Repo.open(blogRepo(env), fetcher);
  const path = `${POSTS}${slug}.md`;
  if (repo.files.has(path)) {
    await repo.commit(`Unpublish blog post: ${slug}`, [{ path, sha: null }, ...(await unusedImages(repo, path, ''))]);
  }
  await new NoteStore(env.DB, owner).clearBlog(slug);
}

/** Values are written as JSON, which is valid YAML, so no title can break the header. */
function toFile(post: BlogPost, publishedOn: string, today: string): string {
  const front = {
    title: post.title.trim(),
    description: post.description.trim(),
    pubDate: publishedOn,
    ...(today !== publishedOn && { updatedDate: today }),
    tags: post.tags,
  };
  const lines = Object.entries(front).map(([name, value]) => `${name}: ${JSON.stringify(value)}`);
  return `---\n${lines.join('\n')}\n---\n\n${post.body.trim()}\n`;
}

const readImageType = (env: Env, owner: string, id: string) =>
  env.DB.prepare('SELECT id, type FROM images WHERE id = ? AND owner_subject = ?').bind(id, owner).first<{ id: string; type: string }>();

/** Deletes published images that no post would show once `path` has the text `body`. */
async function unusedImages(repo: Repo, path: string, body: string): Promise<FileChange[]> {
  const stored = [...repo.files.keys()].filter((file) => file.startsWith(IMAGES) && imageId(file.slice(IMAGES.length)));
  const candidates = stored.filter((file) => !body.includes(file.slice(IMAGES.length)));
  if (candidates.length === 0) return [];
  const others = [...repo.files].filter(([file]) => isPost(file) && file !== path).map(([, sha]) => sha);
  const texts = [...(await repo.read(others)).values()];
  return candidates
    .filter((file) => !texts.some((text) => text.includes(file.slice(IMAGES.length))))
    .map((file) => ({ path: file, sha: null }));
}
