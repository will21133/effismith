# Directional distance function with weakly disposable undesirable outputs, and the Malmquist-Luenberger index, with lpSolve.
# Rscript make_reference_ddf.R  (writes reference_ddf.json next to panel.csv)
library(lpSolve); library(jsonlite)
dir <- dirname(sub("--file=", "", grep("--file=", commandArgs(), value = TRUE)))
d <- read.csv(file.path(dir, "panel.csv")); d <- d[order(d$year), ]
inp <- c("labour", "capital", "energy"); out <- c("sales", "service"); bad <- "co2"
# Largest b with Y'l >= (1 + b) y, B'l = (1 - b) co2, X'l <= (1 - g b) x
beta <- function(o, ref, rts, g) {
  A <- NULL; dr <- c(); b <- c()
  put <- function(l, q, s, r) { A <<- rbind(A, c(l, q, -q)); dr <<- c(dr, s); b <<- c(b, r) }
  for (k in inp) put(ref[[k]], g * o[[k]], "<=", o[[k]])
  for (k in out) put(ref[[k]], -o[[k]], ">=", o[[k]])
  put(ref[[bad]], o[[bad]], "=", o[[bad]])
  if (rts == "vrs") put(rep(1, nrow(ref)), 0, "=", 1)
  z <- lp("max", c(rep(0, nrow(ref)), 1, -1), A, dr, b, scale = 196)
  if (z$status == 0) z$objval else NA
}
D <- function(a, ref, rts = "crs", g = 0) sapply(seq_len(nrow(a)), function(i) beta(a[i, ], ref, rts, g))
res <- list()
a <- d[d$year == 2020, ]
for (r in c("crs", "vrs")) for (g in 0:1) res[[paste("ddf", r, if (g) "non" else "out", sep = "_")]] <- list(eff = 1 / (1 + D(a, a, r, g)), super = sapply(seq_len(nrow(a)), function(i) 1 / (1 + beta(a[i, ], a[-i, ], r, g))))
P <- split(d, d$year); T <- length(P); n <- nrow(P[[1]])
ml <- ec <- c()
for (t in 1:(T - 1)) {
  p <- P[[t]]; q <- P[[t + 1]]
  pp <- D(p, p); qq <- D(q, q); pq <- D(q, p); qp <- D(p, q)
  ml <- c(ml, sqrt((1 + pp) / (1 + pq) * (1 + qp) / (1 + qq))); ec <- c(ec, (1 + pp) / (1 + qq))
}
res$ml <- list(mi = ml, ec = ec)
w <- 1 + D(d, d); res$ml_global <- list(mi = w[1:(n * (T - 1))] / w[-(1:n)])
# The same with freely disposable undesirable outputs
free <- function(o, ref) { A <- rbind(cbind(t(as.matrix(ref[, inp])), 0, 0), cbind(t(as.matrix(ref[, out])), -unlist(o[out]), unlist(o[out])), c(ref[[bad]], o[[bad]], -o[[bad]])); lp("max", c(rep(0, nrow(ref)), 1, -1), A, c("<=", "<=", "<=", ">=", ">=", "<="), unlist(o[c(inp, out, bad)]), scale = 196)$objval }
res$ddf_free <- 1 / (1 + sapply(seq_len(nrow(a)), function(i) free(a[i, ], a)))
# Second stage with standard errors clustered by firm
suppressPackageStartupMessages({ library(AER); library(sandwich) })
d$y <- pmin(1, d$sales / d$labour / quantile(d$sales / d$labour, .7))
v <- function(m) unname(sqrt(diag(vcovCL(m, d$firm)))[1:4])
res$cluster <- list(y = d$y, tobit = v(tobit(y ~ age + region + density, left = -Inf, right = 1, data = d)), ols = v(lm(y ~ age + region + density, data = d)))
write(toJSON(res, digits = 12, auto_unbox = TRUE, na = "null"), file.path(dir, "reference_ddf.json"))
