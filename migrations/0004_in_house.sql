-- 商品・案件の種類：1 = 自社の商品（レポートに「様」を付けない）、0 = 取引先
ALTER TABLE clients ADD COLUMN in_house INTEGER NOT NULL DEFAULT 0;
