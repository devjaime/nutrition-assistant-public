"""Staple foods we look for at each supermarket, by group. Search terms are in Spanish: they are what the stores understand."""
STAPLES = {
    "vegetables": "tomate, cebolla, zanahoria, papa, lechuga, repollo, brócoli, zapallo, zapallo italiano, pimentón, espinaca, acelga, betarraga, pepino, apio, choclo, coliflor, ajo, poroto verde, champiñón",
    "fruit": "manzana, plátano, naranja, limón, pera, palta, kiwi, frutilla, arándano, uva, durazno, sandía, melón",
    "legumes": "lentejas, porotos, garbanzos, arvejas, hummus",
    "grains": "arroz, fideos, spaghetti, avena, pan integral, pan molde, marraqueta, quinoa, harina, couscous, puré, pan hot dog, pan completo",
    "proteins": "pechuga de pollo, trutro, pavo, carne molida, posta, lomo de cerdo, salmón, merluza, reineta, atún, jurel, huevos, tofu, jamón de pavo, vienesas",
    "dairy": "leche descremada, leche semidescremada, leche entera, yogurt natural, yogurt protein, quesillo, queso gauda, queso fresco, mantequilla, bebida de almendra, leche sin lactosa, yogurt sin lactosa, queso sin lactosa",
    "fats": "aceite de oliva, aceite maravilla, almendras, nuez, maní, chía",
    "pantry": "salsa de tomate, sal, azúcar, vinagre, café, té, orégano, aceitunas, mermelada, agua mineral, mayonesa, nori, sushi, jalea, queque, torta",
}
# Fresh foods only count within these store categories; that way "uva" does not bring in grape-flavored water.
CATEGORIES = {
    "vegetables": {"Frutas y Verduras", "Verduras Congeladas"},
    "fruit": {"Frutas y Verduras", "Frutas Congeladas"},
}
GROUPS = {g: [t.strip() for t in v.split(",")] for g, v in STAPLES.items()}
