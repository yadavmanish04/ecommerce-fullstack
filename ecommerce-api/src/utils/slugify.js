const crypto = require('crypto');

function slugify(text) {
  return (
    text
      .toString()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

// Slug pehle se hai to peeche 4 random characters jod do
async function uniqueSlug(Model, text) {
  const base = slugify(text);
  let slug = base;
  while (await Model.exists({ slug })) {
    slug = `${base}-${crypto.randomBytes(2).toString('hex')}`;
  }
  return slug;
}

module.exports = { slugify, uniqueSlug };