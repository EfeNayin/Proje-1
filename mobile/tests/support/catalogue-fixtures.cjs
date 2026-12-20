// Catalogue foods shaped like the server's /nutrition/catalogue answer, for the screen tests.
const chicken = (over = {}) => ({
  id: 'c-chicken', provider: 'usda_fdc', provider_record_id: '171077', dataset: 'SR Legacy', dataset_release: '2018-04',
  published_on: '2019-04-01', verified_on: '2026-12-20', source_url: 'https://fdc.nal.usda.gov/food-details/171077/nutrients',
  source_license: 'CC0 1.0 Universal', name_tr: 'Tavuk göğsü, derisiz ve kemiksiz, çiğ',
  name_en: 'Chicken, broiler or fryers, breast, skinless, boneless, meat only, raw', category: 'protein', category_tr: 'Protein',
  preparation: 'raw', ref_amount: 100, ref_unit: 'g', carb_basis: 'total', calories: 120, protein_g: 22.5, carbs_g: 0, fat_g: 2.62,
  fiber_g: 0, note: null, ...over,
});
const rice = (over = {}) => chicken({
  id: 'c-rice', provider_record_id: '169757', name_tr: 'Beyaz pirinç, uzun taneli, yağsız ve tuzsuz pişmiş',
  name_en: 'Rice, white, long-grain, regular, unenriched, cooked without salt', category: 'grains', category_tr: 'Tahıllar',
  preparation: 'cooked', calories: 130, protein_g: 2.69, carbs_g: 28.17, fat_g: 0.28, fiber_g: 0.4, ...over,
});
module.exports = { chicken, rice };
