from pydantic import BaseModel
from typing import Optional, List

class Offer(BaseModel):
    shop_name: str
    category: str
    area: str
    title: str
    description: Optional[str] = None
    discount: Optional[str] = None
    images: List[str] = []
    expiry_date: Optional[str] = None