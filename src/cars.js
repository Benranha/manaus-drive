// Garagem: carros do jogador, com física própria e preço em créditos do festival.
export const CARS = [
  {
    id: 'camaro', name: 'Chevrolet Camaro SS', year: 2010, tag: 'Muscle car', price: 0, hp: 426, kmh0to100: 4.8, top: 250,
    colors: ['#c4121a', '#f2b705', '#1f4fa8', '#111214', '#f3f3f1', '#ff6a00', '#5b6c3a', '#7a7f87'], accent: 'stripe', rim: '#8e9399', caliper: '#a8141a',
    phys: { power: 1, cd: 0.64 }, stats: { vel: 0.72, acel: 0.7, ctrl: 0.66 },
  },
  {
    id: 'classic', name: 'Clássico V8 1970', year: 1970, tag: 'Clássico', price: 35000, hp: 300, kmh0to100: 6.4, top: 205,
    colors: ['#c50f0f', '#1b5e3b', '#e8c547', '#1a2f6b', '#f1ece0', '#0c0c0d', '#7ab6c9'], rim: '#c8ccd0', caliper: '#3a3a3c',
    phys: { power: 0.7, mass: 1550, muRoad: 0.98, redline: 5800, Iz: 2700, steerMax: 0.6, rearGrip: 1.04, brake: 15500, cd: 0.82 }, stats: { vel: 0.52, acel: 0.48, ctrl: 0.45 },
  },
  {
    id: 'amg', name: 'Mercedes-AMG GT', year: 2017, tag: 'Esportivo', price: 90000, hp: 522, kmh0to100: 3.8, top: 300,
    colors: ['#e6e8ea', '#f2c200', '#111214', '#9aa1a8', '#b3121c', '#1c3f8f', '#2e5b3a'], rim: '#1c1d20', caliper: '#c41a1a',
    phys: { power: 1.34, mass: 1615, muRoad: 1.22, Iz: 2550, rearGrip: 1.14, brake: 22500, cd: 0.56 }, stats: { vel: 0.86, acel: 0.86, ctrl: 0.88 },
  },
  {
    id: 'urus', name: 'Lamborghini Urus Mansory', year: 2021, tag: 'Super SUV', price: 160000, hp: 820, kmh0to100: 3.3, top: 312,
    colors: ['#f4f4f2', '#0b0b0c', '#f2a900', '#2c7a3f', '#d01818', '#56606a', '#1aa2a6'], accent: '#14a4a8', rim: '#1a1b1e', caliper: '#14a4a8',
    phys: { power: 1.46, mass: 2250, muRoad: 1.18, Iz: 4300, h: 0.62, awd: true, rearGrip: 1.08, brake: 30000, cd: 0.6 }, stats: { vel: 0.94, acel: 0.95, ctrl: 0.8 },
  },
];
export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];
