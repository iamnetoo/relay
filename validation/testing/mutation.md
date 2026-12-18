# Mutation testing

Follow `protocols/test-effectiveness.md`. Start with a passing verifier. Perturb one eligible operator in a surviving task fragment per disposable copy. Distinguish rejected, surviving and syntactically invalid mutants. Investigate survivors for real observable differences. A missing verifier or empty candidate set yields no mutation score.
