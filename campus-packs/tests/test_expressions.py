import unittest

import campus_expr
from tools.cases import same
from tools.contracts import ROOT, load


class ExpressionTests(unittest.TestCase):
    def test_shared_engine_examples(self):
        for case in load(ROOT / "examples/expressions.json")["cases"]:
            with self.subTest(expr=case["expr"]):
                actual = campus_expr.eval_expr(case["expr"], case.get("input", {}))
                self.assertTrue(same(actual, case["expect"]), actual)

    def test_invalid_dates_and_terms(self):
        for expr in ("academicTerm('2027-02-29')", "academicTerm('2027-01-01', 0, 8, 8)",
                     "daysBetween('20260201', '2026-02-03')"):
            with self.subTest(expr=expr), self.assertRaises(campus_expr.ExprError):
                campus_expr.eval_expr(expr)
