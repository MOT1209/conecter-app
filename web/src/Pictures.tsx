import { tr } from './lib/i18n.ts';

/** Easy to name aloud and hard to confuse; check.ts picks by index. */
const PICTURES: [picture: string, ar: string, en: string][] = [
  ['🐫', 'جمل', 'camel'], ['🌙', 'هلال', 'moon'], ['🍎', 'تفاحة', 'apple'], ['🚗', 'سيارة', 'car'],
  ['🐟', 'سمكة', 'fish'], ['🌴', 'نخلة', 'palm'], ['⚽', 'كرة', 'ball'], ['🔑', 'مفتاح', 'key'],
  ['🐘', 'فيل', 'elephant'], ['🌻', 'زهرة', 'flower'], ['🍌', 'موزة', 'banana'], ['✈️', 'طائرة', 'plane'],
  ['🐢', 'سلحفاة', 'turtle'], ['⭐', 'نجمة', 'star'], ['🍇', 'عنب', 'grapes'], ['🚲', 'دراجة', 'bicycle'],
  ['🦋', 'فراشة', 'butterfly'], ['☂️', 'مظلة', 'umbrella'], ['🥕', 'جزرة', 'carrot'], ['⛵', 'قارب', 'boat'],
  ['🐓', 'ديك', 'rooster'], ['🔥', 'نار', 'fire'], ['🍉', 'بطيخ', 'watermelon'], ['🎈', 'بالون', 'balloon'],
  ['🐇', 'أرنب', 'rabbit'], ['❄️', 'ثلج', 'snow'], ['🌽', 'ذرة', 'corn'], ['🚀', 'صاروخ', 'rocket'],
  ['🐝', 'نحلة', 'bee'], ['⏰', 'منبه', 'clock'], ['🥚', 'بيضة', 'egg'], ['🎁', 'هدية', 'gift'],
];

export function Pictures({ code }: { code: number[] }) {
  const all = code.map(n => PICTURES[n]);
  return (
    <span className="pictures" role="img" aria-label={all.map(([, ar, en]) => tr(ar, en)).join(tr('، ', ', '))}>
      {all.map(([picture], i) => <span key={i} aria-hidden="true">{picture}</span>)}
    </span>
  );
}
