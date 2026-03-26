"""
贝叶斯优化服务 v2.0
"""
import numpy as np
try:
    import optuna
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    HAS_OPTUNA = True
except ImportError:
    HAS_OPTUNA = False


class OptimizationService:

    def bayesian_optimize(self, constraints: dict, previous_results: list,
                          n_suggestions: int = 8) -> list[dict]:
        param_names = ["catalyst_ratio", "concentration",
                       "temperature", "reaction_time"]
        if not HAS_OPTUNA or len(previous_results) < 3:
            return self._fallback_suggest(constraints, previous_results, n_suggestions)

        study = optuna.create_study(
            direction="maximize",
            sampler=optuna.samplers.TPESampler(seed=42)
        )
        for r in previous_results:
            score = r.get("composite_score")
            if score is None:
                continue
            params = {name: r.get(name, 0) for name in param_names}
            dist   = {}
            for name in param_names:
                c = constraints.get(name, {})
                low, high, step = c.get("min",0), c.get("max",1), c.get("step",0)
                dist[name] = (optuna.distributions.FloatDistribution(
                    low=low, high=high, step=step if step > 0 else None
                ))
            study.add_trial(
                optuna.trial.create_trial(
                    params=params, distributions=dist, values=[score]
                )
            )

        suggestions = []
        avg = np.mean([r.get("composite_score",0) for r in previous_results
                       if r.get("composite_score") is not None])

        def objective(trial):
            p = {}
            for name in param_names:
                c = constraints.get(name, {})
                low, high, step = c.get("min",0), c.get("max",1), c.get("step",0)
                p[name] = trial.suggest_float(name, low, high,
                                              step=step if step > 0 else None)
            suggestions.append(p)
            return avg

        study.optimize(objective, n_trials=n_suggestions)

        experiments = []
        for i, s in enumerate(suggestions):
            exp = {"experiment_index": i + 1}
            for name in param_names:
                c = constraints.get(name, {})
                val = max(c.get("min",0), min(c.get("max",1), s.get(name, 0)))
                exp[name] = round(float(val), 6)
            experiments.append(exp)
        return experiments

    def _fallback_suggest(self, constraints, previous_results, n_suggestions):
        param_names = ["catalyst_ratio", "concentration",
                       "temperature", "reaction_time"]
        best, best_score = None, -1
        for r in previous_results:
            s = r.get("composite_score")
            if s is not None and s > best_score:
                best_score, best = s, r

        experiments = []
        if best:
            for i in range(n_suggestions // 2):
                exp = {"experiment_index": i + 1}
                for name in param_names:
                    c = constraints.get(name, {})
                    low, high = c.get("min",0), c.get("max",1)
                    center = best.get(name, (low+high)/2)
                    spread = (high - low) * 0.15
                    val    = np.clip(np.random.normal(center, spread), low, high)
                    step   = c.get("step", 0)
                    if step > 0:
                        val = round((val - low) / step) * step + low
                    exp[name] = round(float(val), 6)
                experiments.append(exp)

        start = len(experiments)
        for i in range(n_suggestions - start):
            exp = {"experiment_index": start + i + 1}
            for name in param_names:
                c = constraints.get(name, {})
                low, high = c.get("min",0), c.get("max",1)
                val  = np.random.uniform(low, high)
                step = c.get("step", 0)
                if step > 0:
                    val = round((val - low) / step) * step + low
                exp[name] = round(float(val), 6)
            experiments.append(exp)
        return experiments


optimization_service = OptimizationService()