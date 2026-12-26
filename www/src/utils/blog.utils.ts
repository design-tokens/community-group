import { getCollection } from 'astro:content';

/** Every post on the blog, newest first. Used by the blog page and the RSS feed. */
export async function getBlogPosts() {
  const posts = await getCollection('posts');
  const w3c = await getCollection('w3c');

  return [...posts, ...w3c].sort(
    (a, b) => b.data.date.getTime() - a.data.date.getTime(),
  );
}
