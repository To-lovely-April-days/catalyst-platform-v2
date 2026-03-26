"""
DOE 实验设计引擎 v2.0
"""
import numpy as np
from pyDOE3 import lhs, bbdesign


class DOEService:

    def generate_design(self, constraints: dict, method: str = "latin_hypercube",
                        n_samples: int = 16,
                        previous_results: list = None) -> list[dict]:
        param_names = ["catalyst_ratio", "concentration",
                       "temperature", "reaction_time"]
        bounds, steps = [], []
        for name in param_names:
            c = constraints.get(name, {})
            bounds.append((c.get("min", 0), c.get("max", 1)))
            steps.append(c.get("step", 0))

        if method == "full_factorial":
            matrix = self._full_factorial(bounds, steps, n_samples)
        elif method == "box_behnken":
            matrix = self._box_behnken(bounds)
        else:
            matrix = self._latin_hypercube(bounds, n_samples)

        matrix = self._snap_to_grid(matrix, bounds, steps)

        experiments = []
        for i, row in enumerate(matrix):
            exp = {"experiment_index": i + 1}
            for j, name in enumerate(param_names):
                exp[name] = round(float(row[j]), 6)
            experiments.append(exp)
        return experiments

    def _latin_hypercube(self, bounds, n_samples):
        n_factors = len(bounds)
        lhs_design = lhs(n_factors, samples=n_samples, criterion="maximin")
        result = np.zeros_like(lhs_design)
        for i, (low, high) in enumerate(bounds):
            result[:, i] = lhs_design[:, i] * (high - low) + low
        return result

    def _full_factorial(self, bounds, steps, max_samples):
        levels = []
        for (low, high), step in zip(bounds, steps):
            n = int((high - low) / step) + 1 if step > 0 else 3
            levels.append(min(n, 5))
        total = 1
        for n in levels:
            total *= n
        if total > max_samples * 2:
            return self._latin_hypercube(bounds, max_samples)
        grids = [np.linspace(low, high, n)
                 for (low, high), n in zip(bounds, levels)]
        mesh = np.meshgrid(*grids, indexing="ij")
        points = np.column_stack([m.ravel() for m in mesh])
        if len(points) > max_samples:
            idx = np.random.choice(len(points), max_samples, replace=False)
            points = points[idx]
        return points

    def _box_behnken(self, bounds):
        n = len(bounds)
        if n < 3:
            return self._latin_hypercube(bounds, 12)
        bb = bbdesign(n).astype(float)
        result = np.zeros_like(bb)
        for i, (low, high) in enumerate(bounds):
            mid, half = (low + high) / 2, (high - low) / 2
            result[:, i] = mid + bb[:, i] * half
        return result

    def _snap_to_grid(self, matrix, bounds, steps):
        result = matrix.copy()
        for i, ((low, high), step) in enumerate(zip(bounds, steps)):
            if step > 0:
                result[:, i] = np.round((result[:, i] - low) / step) * step + low
            result[:, i] = np.clip(result[:, i], low, high)
        return result


doe_service = DOEService()