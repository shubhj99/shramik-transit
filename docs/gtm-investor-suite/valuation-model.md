# Valuation and unit economics

This is a scenario model. Use the /valuation page to edit assumptions and export input and output rows to CSV.

## Base inputs

| Input | Value |
| --- | --- |
| Clusters, plants per cluster, workers per plant | 5, 8, 375 |
| SaaS fee | ₹250 per worker per month |
| Ride take-rate, occupancy, EV mix | 15%, 85%, 40% |
| Seats, trip distance, fare, monthly rides | 13, 19 km, ₹55, 36 |
| Driver, energy, fixed operating cost | ₹12/km; ₹8.20 diesel or ₹3.30 EV/km; ₹5.80/km |
| Employer subsidy assumption | 80% of gross fare |
| CAC, monthly churn, WACC | ₹1,800, 2.5%, 20% |
| Terminal growth, exit multiple, venture hurdle | 4.5%, 8× ARR, 35% IRR |

## Formulas

- Available seat-kilometres equal seats times distance. Ride GMV equals occupied seats times fare. Vendor trip contribution deducts platform take and fleet operating cost.
- Platform trip contribution equals take-rate revenue minus ride service cost. Worker LTV uses monthly gross profit divided by assumed monthly churn. Payback divides CAC by monthly gross profit when positive.
- Worker counts expand by 1.00×, 1.75×, 2.80×, 4.10× and 5.60× across FY27–FY31. ARR equals active workers times monthly fee times 12. Revenue adds managed ride fees to ARR. GMV is the full gross fare value.
- EBITDA deducts software and ride servicing costs and R&D, park operations and administration. FCF deducts cash tax, capital expenditure and the working capital increase from EBITDA.
- DCF discounts year-end FCF plus either a Gordon terminal value if terminal year FCF is positive and WACC exceeds perpetual growth, or an exit EV/ARR terminal value. Venture method discounts exit ARR times the selected multiple at the assumed hurdle rate. Comparable scenarios apply 6×, 8× and 10× to forward SaaS ARR.

The model excludes financing proceeds, fleet loans, carbon credit income, and enterprise value to equity value adjustments.
