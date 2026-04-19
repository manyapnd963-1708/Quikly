import {
  db,
  usersTable,
  categoriesTable,
  brandsTable,
  productsTable,
  darkStoresTable,
  inventoryTable,
  deliveryPartnersTable,
  couponsTable,
} from "@workspace/db";
import bcrypt from "bcryptjs";
import { sql } from "drizzle-orm";

async function seed() {
  console.log("🌱 Starting seed...");

  const adminHash = await bcrypt.hash("Admin@123", 12);
  const userHash = await bcrypt.hash("User@123", 12);
  const riderHash = await bcrypt.hash("Rider@123", 12);

  const [admin] = await db
    .insert(usersTable)
    .values({
      name: "Super Admin",
      email: "admin@zepto.com",
      phone: "9000000001",
      passwordHash: adminHash,
      role: "admin",
    })
    .onConflictDoNothing()
    .returning();

  const [customer] = await db
    .insert(usersTable)
    .values({
      name: "Rahul Sharma",
      email: "rahul@example.com",
      phone: "9000000002",
      passwordHash: userHash,
      role: "customer",
      walletBalance: "500.00",
    })
    .onConflictDoNothing()
    .returning();

  const [riderUser] = await db
    .insert(usersTable)
    .values({
      name: "Arjun Singh",
      email: "arjun.rider@zepto.com",
      phone: "9000000003",
      passwordHash: riderHash,
      role: "rider",
    })
    .onConflictDoNothing()
    .returning();

  console.log("✅ Users seeded");

  const categoryData = [
    { name: "Dairy & Eggs", slug: "dairy-eggs", sortOrder: 1 },
    { name: "Fruits & Vegetables", slug: "fruits-vegetables", sortOrder: 2 },
    { name: "Staples & Grains", slug: "staples-grains", sortOrder: 3 },
    { name: "Snacks", slug: "snacks", sortOrder: 4 },
    { name: "Beverages", slug: "beverages", sortOrder: 5 },
    { name: "Personal Care", slug: "personal-care", sortOrder: 6 },
    { name: "Household", slug: "household", sortOrder: 7 },
  ];

  const categories = await db
    .insert(categoriesTable)
    .values(categoryData)
    .onConflictDoNothing()
    .returning();

  console.log("✅ Categories seeded");

  const brands = await db
    .insert(brandsTable)
    .values([
      { name: "Amul", slug: "amul" },
      { name: "Mother Dairy", slug: "mother-dairy" },
      { name: "Lay's", slug: "lays" },
      { name: "Haldiram's", slug: "haldirams" },
      { name: "Tata", slug: "tata" },
      { name: "Maggi", slug: "maggi" },
      { name: "Bisleri", slug: "bisleri" },
    ])
    .onConflictDoNothing()
    .returning();

  console.log("✅ Brands seeded");

  const getCatId = (slug: string) => categories.find((c) => c.slug === slug)?.id ?? 1;
  const getBrandId = (slug: string) => brands.find((b) => b.slug === slug)?.id ?? 1;

  const products = await db
    .insert(productsTable)
    .values([
      { sku: "AMUL-MILK-500", name: "Amul Full Cream Milk 500ml", categoryId: getCatId("dairy-eggs"), brandId: getBrandId("amul"), mrp: "28.00", sellingPrice: "26.00", unit: "500ml" },
      { sku: "AMUL-MILK-1L", name: "Amul Full Cream Milk 1L", categoryId: getCatId("dairy-eggs"), brandId: getBrandId("amul"), mrp: "56.00", sellingPrice: "54.00", unit: "1L" },
      { sku: "MD-MILK-500", name: "Mother Dairy Milk 500ml", categoryId: getCatId("dairy-eggs"), brandId: getBrandId("mother-dairy"), mrp: "27.00", sellingPrice: "25.00", unit: "500ml" },
      { sku: "AMUL-BUTTER-100", name: "Amul Butter 100g", categoryId: getCatId("dairy-eggs"), brandId: getBrandId("amul"), mrp: "55.00", sellingPrice: "52.00", unit: "100g" },
      { sku: "AMUL-CURD-400", name: "Amul Dahi 400g", categoryId: getCatId("dairy-eggs"), brandId: getBrandId("amul"), mrp: "40.00", sellingPrice: "38.00", unit: "400g" },
      { sku: "TATA-RICE-5KG", name: "Tata Sampann Premium Rice 5kg", categoryId: getCatId("staples-grains"), brandId: getBrandId("tata"), mrp: "350.00", sellingPrice: "320.00", unit: "5kg" },
      { sku: "TATA-RICE-10KG", name: "Tata Sampann Premium Rice 10kg", categoryId: getCatId("staples-grains"), brandId: getBrandId("tata"), mrp: "680.00", sellingPrice: "620.00", unit: "10kg" },
      { sku: "LAYS-CLASSIC-50", name: "Lay's Classic Salted 50g", categoryId: getCatId("snacks"), brandId: getBrandId("lays"), mrp: "20.00", sellingPrice: "20.00", unit: "50g" },
      { sku: "LAYS-CREAM-ONION-73", name: "Lay's Cream & Onion 73g", categoryId: getCatId("snacks"), brandId: getBrandId("lays"), mrp: "30.00", sellingPrice: "30.00", unit: "73g" },
      { sku: "HALDIRAMS-ALOO-150", name: "Haldiram's Aloo Bhujia 150g", categoryId: getCatId("snacks"), brandId: getBrandId("haldirams"), mrp: "65.00", sellingPrice: "60.00", unit: "150g" },
      { sku: "MAGGI-2MIN-70", name: "Maggi 2-Minute Noodles 70g", categoryId: getCatId("snacks"), brandId: getBrandId("maggi"), mrp: "15.00", sellingPrice: "14.00", unit: "70g" },
      { sku: "BISLERI-1L", name: "Bisleri Mineral Water 1L", categoryId: getCatId("beverages"), brandId: getBrandId("bisleri"), mrp: "20.00", sellingPrice: "18.00", unit: "1L" },
      { sku: "TATA-TEA-500", name: "Tata Tea Premium 500g", categoryId: getCatId("beverages"), brandId: getBrandId("tata"), mrp: "220.00", sellingPrice: "210.00", unit: "500g" },
      { sku: "TOMATO-1KG", name: "Fresh Tomatoes 1kg", categoryId: getCatId("fruits-vegetables"), brandId: null, mrp: "50.00", sellingPrice: "45.00", unit: "1kg" },
      { sku: "ONION-1KG", name: "Fresh Onions 1kg", categoryId: getCatId("fruits-vegetables"), brandId: null, mrp: "40.00", sellingPrice: "35.00", unit: "1kg" },
    ])
    .onConflictDoNothing()
    .returning();

  await db
    .update(productsTable)
    .set({ substituteProductId: products.find((p) => p.sku === "MD-MILK-500")?.id })
    .where(sql`sku = 'AMUL-MILK-500'`);

  console.log("✅ Products seeded");

  const stores = await db
    .insert(darkStoresTable)
    .values([
      {
        name: "Zepto Dark Store - South Delhi",
        code: "ZPT-DEL-001",
        addressLine: "12, Hauz Khas Village",
        city: "New Delhi",
        pincode: "110016",
        lat: "28.5433",
        lng: "77.2066",
        servicePincodes: ["110016", "110017", "110048", "110049"],
        maxDeliveryRadiusKm: "5.00",
        avgPickingTimeMins: 3,
        avgPackingTimeMins: 2,
      },
      {
        name: "Zepto Dark Store - Noida",
        code: "ZPT-NOI-001",
        addressLine: "Sector 62, Noida",
        city: "Noida",
        pincode: "201301",
        lat: "28.6273",
        lng: "77.3711",
        servicePincodes: ["201301", "201302", "201303"],
        maxDeliveryRadiusKm: "6.00",
        avgPickingTimeMins: 3,
        avgPackingTimeMins: 2,
      },
      {
        name: "Zepto Dark Store - Gurgaon",
        code: "ZPT-GGN-001",
        addressLine: "DLF Cyber City, Gurgaon",
        city: "Gurgaon",
        pincode: "122002",
        lat: "28.4595",
        lng: "77.0266",
        servicePincodes: ["122002", "122001", "122016"],
        maxDeliveryRadiusKm: "7.00",
        avgPickingTimeMins: 4,
        avgPackingTimeMins: 2,
      },
    ])
    .onConflictDoNothing()
    .returning();

  console.log("✅ Dark stores seeded");

  if (stores.length > 0 && products.length > 0) {
    const inventoryValues = [];
    for (const store of stores) {
      for (const product of products) {
        const qty = Math.floor(Math.random() * 50) + 10;
        inventoryValues.push({
          storeId: store.id,
          productId: product.id,
          quantity: qty,
          reservedQuantity: 0,
          lowStockThreshold: 5,
        });
      }
    }

    await db.insert(inventoryTable).values(inventoryValues).onConflictDoNothing();
  }

  console.log("✅ Inventory seeded");

  if (riderUser) {
    await db
      .insert(deliveryPartnersTable)
      .values({
        userId: riderUser.id,
        name: "Arjun Singh",
        phone: "9000000003",
        vehicleType: "bike",
        vehicleNumber: "DL-01-AB-1234",
        status: "available",
        currentLat: "28.5433",
        currentLng: "77.2066",
        currentPincode: "110016",
        isVerified: true,
      })
      .onConflictDoNothing();
  }

  await db
    .insert(deliveryPartnersTable)
    .values({
      name: "Suresh Kumar",
      phone: "9000000099",
      vehicleType: "bike",
      vehicleNumber: "DL-02-CD-5678",
      status: "available",
      currentLat: "28.5500",
      currentLng: "77.2100",
      currentPincode: "110016",
      isVerified: true,
    })
    .onConflictDoNothing();

  console.log("✅ Delivery partners seeded");

  const now = new Date();
  const futureDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  await db
    .insert(couponsTable)
    .values([
      {
        code: "FIRST10",
        description: "10% off on your first order",
        discountType: "PERCENTAGE",
        discountValue: "10.00",
        minOrderAmount: "100.00",
        maxDiscountAmount: "100.00",
        isFirstOrderOnly: true,
        perUserLimit: 1,
        expiresAt: futureDate,
      },
      {
        code: "FLAT50",
        description: "Flat ₹50 off on orders above ₹299",
        discountType: "FLAT",
        discountValue: "50.00",
        minOrderAmount: "299.00",
        perUserLimit: 2,
        expiresAt: futureDate,
      },
      {
        code: "ZEPTO20",
        description: "20% off up to ₹150 on orders above ₹499",
        discountType: "PERCENTAGE",
        discountValue: "20.00",
        minOrderAmount: "499.00",
        maxDiscountAmount: "150.00",
        perUserLimit: 3,
        expiresAt: futureDate,
      },
    ])
    .onConflictDoNothing();

  console.log("✅ Coupons seeded");

  console.log("\n🚀 Seed complete!");
  console.log("\n📋 Test Credentials:");
  console.log("  Admin:    admin@zepto.com / Admin@123");
  console.log("  Customer: rahul@example.com / User@123");
  console.log("  Rider:    arjun.rider@zepto.com / Rider@123");
  console.log("\n🏪 Dark Stores: South Delhi, Noida, Gurgaon");
  console.log("📦 Products: 15 products across 7 categories");
  console.log("🎟️ Coupons: FIRST10, FLAT50, ZEPTO20");

  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
