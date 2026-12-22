# Reference results for the test suite. Run: Rscript tests/fixtures/make_reference.R
# Needs: Benchmarking, lpSolve, frontier, AER, jsonlite
suppressPackageStartupMessages({ library(Benchmarking); library(lpSolve); library(frontier); library(AER); library(jsonlite) })
args <- commandArgs(trailingOnly = FALSE)
dir <- dirname(sub("--file=", "", args[grep("--file=", args)]))
set.seed(42)
n <- 30; T <- 4
firm <- sprintf("Firm %02d", 1:n)
size <- rlnorm(n, 4, .6); skill <- pmin(1, 1 - abs(rnorm(n, 0, .18))); region <- rep(c(0, 1), length.out = n); age <- round(runif(n, 3, 40))
d <- do.call(rbind, lapply(1:T, function(t) {
  labour <- size * rlnorm(n, 0, .15); capital <- size * 2 * rlnorm(n, 0, .2); energy <- size * .5 * rlnorm(n, 0, .2)
  e <- pmin(1, skill * rlnorm(n, 0, .05)); f <- 1.03^(t - 1)
  out <- f * e * labour^.4 * capital^.35 * energy^.2
  data.frame(firm = firm, year = 2019 + t, labour = round(labour, 2), capital = round(capital, 2), energy = round(energy, 2), sales = round(out * rlnorm(n, 0, .08), 2), service = round(out * .6 * rlnorm(n, 0, .15), 2), co2 = round(energy * (2 - e) * rlnorm(n, 0, .1), 2), age = age + t - 1, region = region, density = round(100 * (1 - e) * runif(n) + rnorm(n, 50, 8), 1))
}))
write.csv(d, file.path(dir, "panel.csv"), row.names = FALSE)
a <- d[d$year == 2020, ]
X <- as.matrix(a[, c("labour", "capital", "energy")]); Y <- as.matrix(a[, c("sales", "service")]); B <- as.matrix(a[, "co2", drop = FALSE])
out <- list(R = R.version.string, versions = sapply(c("Benchmarking", "frontier", "AER"), function(p) as.character(packageVersion(p))))
for (r in c("crs", "vrs", "drs", "irs")) for (o in c("in", "out")) {
  e <- dea(X, Y, RTS = r, ORIENTATION = o, SLACK = TRUE); s <- sdea(X, Y, RTS = r, ORIENTATION = o)
  v <- eff(e); w <- eff(s); if (o == "out") { v <- 1 / v; w <- 1 / w }
  w[!is.finite(w) | w == 0] <- NA   # no solution
  out[[paste("radial", r, o, sep = "_")]] <- list(eff = unname(v), super = unname(w), slack = unname(rowSums(cbind(e$sx, e$sy))))
}
# SBM as linear programmes written out here, with and without the undesirable output; deaR where it has the model
sbm <- function(i, rts, orient, bad, super = FALSE) {
  m <- ncol(X); s <- ncol(Y); u <- if (bad) 1 else 0; J <- if (super) setdiff(1:n, i) else 1:n; k <- length(J)
  sg <- if (super) -1 else 1
  # variables: t, lambda, s-, s+, sb
  N <- 1 + k + m + s + u
  A <- NULL; b <- NULL; dr <- NULL
  add <- function(row, rhs, dir) { A <<- rbind(A, row); b <<- c(b, rhs); dr <<- c(dr, dir) }
  for (q in 1:m) { r <- numeric(N); r[1] <- -X[i, q]; r[1 + 1:k] <- X[J, q]; r[1 + k + q] <- sg; add(r, 0, if (super) "<=" else "=") }
  for (q in 1:s) { r <- numeric(N); r[1] <- -Y[i, q]; r[1 + 1:k] <- Y[J, q]; r[1 + k + m + q] <- -sg; add(r, 0, if (super) ">=" else "=") }
  if (bad) { r <- numeric(N); r[1] <- -B[i, 1]; r[1 + 1:k] <- B[J, 1]; r[1 + k + m + s + 1] <- sg; add(r, 0, if (super) "<=" else "=") }
  if (rts == "vrs") { r <- numeric(N); r[1] <- -1; r[1 + 1:k] <- 1; add(r, 0, "=") }
  if (super && orient == "in") for (q in 1:(s + u)) { r <- numeric(N); r[1 + k + m + q] <- 1; add(r, 0, "=") }
  if (super && orient == "out") for (q in 1:m) { r <- numeric(N); r[1 + k + q] <- 1; add(r, 0, "=") }
  wo <- c(1 / Y[i, ], if (bad) 1 / B[i, 1]) / (s + u); wi <- 1 / X[i, ] / m
  obj <- numeric(N); r <- numeric(N); r[1] <- 1
  if (orient != "out") { obj[1] <- 1; obj[1 + k + 1:m] <- -sg * wi }
  if (orient == "non") r[1 + k + m + 1:(s + u)] <- sg * wo
  if (orient == "out") obj[1 + k + m + 1:(s + u)] <- -sg * wo
  add(r, 1, "=")
  z <- lp("min", obj, A, dr, b, scale = 196)
  if (z$status != 0) return(NA)
  if (orient == "out") 1 / (1 - z$objval) else z$objval
}
for (bad in c(FALSE, TRUE)) for (r in c("crs", "vrs")) for (o in c("non", "in", "out")) {
  e <- sapply(1:n, sbm, rts = r, orient = o, bad = bad)
  s <- sapply(1:n, function(i) if (e[i] > 1 - 1e-6) sbm(i, r, o, bad, TRUE) else e[i])
  out[[paste("sbm", if (bad) "bad" else "good", r, o, sep = "_")]] <- list(eff = e, super = s)
}
# Malmquist index: distances of one period against the frontier of another
P <- split(d, d$year)
xy <- function(g) list(X = as.matrix(g[, c("labour", "capital", "energy")]), Y = as.matrix(g[, c("sales", "service")]))
E <- function(a, b, r, o) { u <- xy(a); v <- xy(b); e <- eff(dea(u$X, u$Y, RTS = r, ORIENTATION = o, XREF = v$X, YREF = v$Y)); if (o == "out") 1 / e else e }
for (o in c("in", "out")) {
  mi <- ec <- pec <- c()
  for (t in 1:(T - 1)) {
    a <- P[[t]]; b <- P[[t + 1]]
    ec <- c(ec, E(b, b, "crs", o) / E(a, a, "crs", o)); pec <- c(pec, E(b, b, "vrs", o) / E(a, a, "vrs", o))
    mi <- c(mi, sqrt(E(b, a, "crs", o) / E(a, a, "crs", o) * E(b, b, "crs", o) / E(a, b, "crs", o)))
  }
  out[[paste0("malmquist_", o)]] <- list(mi = unname(mi), ec = unname(ec), pec = unname(pec))
}
g <- E(d, d, "crs", "in"); out$malmquist_global <- list(mi = unname(g[-(1:n)] / g[1:(n * (T - 1))]))
mm <- malmquist(as.matrix(d[, 3:5]), as.matrix(d[, 6:7]), ID = d$firm, TIME = d$year, RTS = "crs", ORIENTATION = "in")
out$malmquist_pkg <- list(m = unname(mm$m), id = as.character(mm$id), time = mm$time)
a <- d[d$year == 2020, ]
eff1 <- out$radial_vrs_in$eff
tb <- tobit(eff1 ~ age + region + density, left = -Inf, right = 1, data = a)
st <- summary(tb)
out$tobit <- list(coef = unname(coef(tb)), se = unname(sqrt(diag(vcov(tb)))[1:4]), sigma = tb$scale, logLik = as.numeric(logLik(tb)))
sl <- X[, 1] * 0 + (X[, 1] - (as.matrix(dea(X, Y, RTS = "vrs", ORIENTATION = "in")$lambda) %*% X)[, 1])
sf <- sfa(sl ~ age + region + density, data = cbind(a, sl = sl), ineffDecrease = FALSE)
out$sfa <- list(y = unname(sl), coef = unname(coef(sf)), se = unname(sqrt(diag(vcov(sf)))), logLik = as.numeric(logLik(sf)))
la <- log(d[, c("sales", "labour", "capital", "energy")])
sp <- sfa(sales ~ labour + capital + energy, data = la)
out$sfa_prod <- list(coef = unname(coef(sp)), se = unname(sqrt(diag(vcov(sp)))), logLik = as.numeric(logLik(sp)), eff = unname(as.numeric(efficiencies(sp, asInData = TRUE))))
bt <- dea.boot(X, Y, NREP = 2000, RTS = "vrs", ORIENTATION = "in")
out$boot <- list(bc = unname(bt$eff.bc), lo = unname(bt$conf.int[, 1]), hi = unname(bt$conf.int[, 2]))
write(toJSON(out, digits = 12, auto_unbox = TRUE, na = "null"), file.path(dir, "reference.json"))
