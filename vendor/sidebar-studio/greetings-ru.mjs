// Obsidian Prism — Russian (ru) greeting pools for Sidebar Studio (vendor/sidebar-studio/state-machine.mjs)
// Extracted standalone ESM module to keep legacy monolith state-machine.mjs within Constitution Law 2 size ratchet.
export const RU_GREETING_POOL = Object.freeze({
  withUser: Object.freeze([
    'Привет, {user}!',
    'С возвращением, {user}!',
    'Над чем поработаем сегодня, {user}?',
    'Начнём, когда будете готовы, {user}.',
  ]),
  anonymous: Object.freeze([
    'С возвращением!',
    'Над чем поработаем сегодня?',
    'Начнём, когда будете готовы.',
  ]),
});

export const RU_HERO_GREETING_POOL = Object.freeze({
  eyebrowWithUser: Object.freeze([
    'Привет, {user}',
    'Рад видеть вас снова, {user}',
    'Готовы начать, {user}?',
  ]),
  eyebrowAnonymous: Object.freeze([
    'Привет',
    'С возвращением',
    'Начнём, когда будете готовы',
  ]),
  headlines: Object.freeze([
    'С чего начнём?',
    'Чем могу помочь сегодня?',
    'Что хотите изучить?',
  ]),
});
