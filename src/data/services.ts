export type Category = 'Haircuts' | 'Beard & Grooming' | 'Combos'
export type Service = { name: string; category: Category; price: number; duration: string; description: string; popular?: boolean }

// Illustrative prices: replace with the shop's approved service menu before launch.
export const services: Service[] = [
  { name: 'Standard Cut', category: 'Haircuts', price: 180, duration: '35 min', description: 'A clean classic cut, finished to suit your style.' },
  { name: 'Mid Skin Fade', category: 'Haircuts', price: 230, duration: '45 min', description: 'A seamless fade, sharp blend and crisp finish.', popular: true },
  { name: 'Low Taper', category: 'Haircuts', price: 220, duration: '40 min', description: 'A softer taper around the temples and neckline.' },
  { name: 'Buzz Cut', category: 'Haircuts', price: 120, duration: '20 min', description: 'One length, all over. Quick, confident and clean.' },
  { name: 'Kids Cut', category: 'Haircuts', price: 150, duration: '30 min', description: 'A fresh, fuss-free cut for the young gents.' },
  { name: 'Textured Crop', category: 'Haircuts', price: 210, duration: '40 min', description: 'Short sides with a textured, easy-to-style top.' },
  { name: 'Classic Side Part', category: 'Haircuts', price: 220, duration: '40 min', description: 'A timeless, neatly tapered cut with a defined part.' },
  { name: 'Lineup / Edge-Up', category: 'Beard & Grooming', price: 100, duration: '15 min', description: 'Bring the edges back into focus.' },
  { name: 'Beard Trim', category: 'Beard & Grooming', price: 150, duration: '25 min', description: 'Shape, tidy and define your beard.' },
  { name: 'Hot Towel Shave', category: 'Beard & Grooming', price: 190, duration: '30 min', description: 'A close shave with a warm towel finish.' },
  { name: 'Cut + Beard', category: 'Combos', price: 320, duration: '60 min', description: 'A full reset: haircut, beard detail and finish.', popular: true },
  { name: 'Cut + Hot Towel', category: 'Combos', price: 350, duration: '70 min', description: 'The full chair experience, head to chin.' },
]

export const addOns = [
  { name: 'Wash & style', price: 50 },
  { name: 'Hair design', price: 60 },
  { name: 'Beard oil finish', price: 40 },
]
