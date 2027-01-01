from .engineering import VIDEO as engineering
from .product import VIDEO as product
from .state import VIDEO as state

VIDEOS = {v.name: v for v in (state, product, engineering)}
