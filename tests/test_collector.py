import json, pathlib, unittest
from collector.nutrition import number
from collector.products import matches
from collector.web import objects, resolve

DATA = pathlib.Path(__file__).parent.parent / "engine" / "data"


class CollectorTests(unittest.TestCase):
    def test_matches(self):
        self.assertTrue(matches("yogurt natural", "Yoghurt Natural Soprole 1 kg"))
        self.assertTrue(matches("porotos", "Poroto Negro 1 kg"))
        self.assertFalse(matches("nueces", "Pan Proteínas Mestemacher con Nueces 250 g"))

    def test_number(self):
        self.assertEqual(number("15,50"), 15.5)
        self.assertIsNone(number("-"))

    def test_objects_and_references(self):
        t = '1:["$","div",null,{"p":[{"c":["Frutas"]}]}]\n2:{"productId":"9","c":"$1:props:p:0:c"}'
        self.assertEqual(next(objects(t, '{"productId"'))["productId"], "9")
        self.assertEqual(resolve(t, "$1:props:p:0:c"), ["Frutas"])
        self.assertIsNone(resolve(t, "$9:x"))

    def test_everything_shown_is_in_both_languages(self):
        foods, recipes = (json.loads((DATA / f"{n}.json").read_text()) for n in ("foods", "recipes"))
        for text in [f["name"] for f in foods.values()] + [r[k] for r in recipes for k in ("name", "steps")]:
            self.assertEqual(sorted(text), ["en", "es"])
            self.assertTrue(text["en"].strip() and text["es"].strip())
        for r in recipes:
            self.assertLessEqual(set(r["ingredients"]), set(foods))


if __name__ == "__main__":
    unittest.main()
