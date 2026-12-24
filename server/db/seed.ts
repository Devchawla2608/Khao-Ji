import 'dotenv/config';
import { connectMongo } from './connect.ts';
import { Models } from '../models/index.ts';
import { DEMO_COUPONS, DEMO_MENU_ITEMS, DEMO_RESTAURANTS } from './seedData.ts';

async function runSeed() {
  const connected = await connectMongo();
  if (!connected) {
    console.error(
      'MONGODB_URI is not configured or unreachable. Set MONGODB_URI in your environment and retry.'
    );
    process.exit(1);
  }

  console.log('Seeding MongoDB Atlas with clearly labelled demo records...');

  for (const r of DEMO_RESTAURANTS) {
    const restDoc = await Models.Restaurant.findOneAndUpdate(
      { slug: r.slug },
      {
        $set: {
          name: r.name,
          slug: r.slug,
          description: r.description,
          coverImage: r.coverImage,
          gallery: r.gallery,
          cuisines: r.cuisines,
          category: r.category,
          isPureVeg: r.isPureVeg,
          hasVeg: r.hasVeg,
          hasNonVeg: r.hasNonVeg,
          averageCostForTwo: r.averageCostForTwo,
          priceRange: r.priceRange,
          rating: r.rating,
          reviewCount: r.reviewCount,
          avgPrepTimeMins: r.avgPrepTimeMins,
          deliveryRadiusKm: r.deliveryRadiusKm,
          deliveryFee: r.deliveryFee,
          packagingFee: r.packagingFee,
          minOrderAmount: r.minOrderAmount,
          contactPhone: r.contactPhone,
          address: r.address,
          location: r.location,
          isOpen: r.isOpen,
          isApproved: r.isApproved,
          isFeatured: r.isFeatured,
          isNewlyLaunched: r.isNewlyLaunched,
          isDemo: true,
          offerBanner: r.offerBanner,
        },
      },
      { upsert: true, new: true }
    );

    const restItems = DEMO_MENU_ITEMS.filter((i) => i.restaurantId === r.id);
    const categoryNames = [...new Set(restItems.map((i) => i.categoryName))];

    for (let idx = 0; idx < categoryNames.length; idx++) {
      const catName = categoryNames[idx];
      const catDoc = await Models.FoodCategory.findOneAndUpdate(
        { restaurantId: restDoc._id, name: catName },
        { $set: { sortOrder: idx, isActive: true } },
        { upsert: true, new: true }
      );

      for (const item of restItems.filter((i) => i.categoryName === catName)) {
        const custIds = [];
        for (const group of item.customizations) {
          const custDoc = await Models.FoodCustomization.findOneAndUpdate(
            { restaurantId: restDoc._id, name: group.name },
            {
              $set: {
                type: group.type,
                isRequired: group.isRequired,
                maxSelect: group.maxSelect,
                options: group.options,
              },
            },
            { upsert: true, new: true }
          );
          custIds.push(custDoc._id);
        }

        await Models.FoodItem.findOneAndUpdate(
          { restaurantId: restDoc._id, name: item.name },
          {
            $set: {
              categoryId: catDoc._id,
              description: item.description,
              imageUrl: item.imageUrl,
              price: item.price,
              discountedPrice: item.discountedPrice,
              isVeg: item.isVeg,
              isBestseller: item.isBestseller,
              isAvailable: item.isAvailable,
              spiceLevel: item.spiceLevel,
              prepTimeMins: item.prepTimeMins,
              rating: item.rating,
              ratingCount: item.ratingCount,
              customizationIds: custIds,
            },
          },
          { upsert: true, new: true }
        );
      }
    }

    // Seed daily operating hours (0..6)
    for (let day = 0; day <= 6; day++) {
      await Models.RestaurantOperatingHours.findOneAndUpdate(
        { restaurantId: restDoc._id, dayOfWeek: day },
        {
          $set: {
            openTime: r.slug === 'demo-chatora-gali-chaat' ? '16:00' : '09:00',
            closeTime: '23:00',
            isClosed: false,
          },
        },
        { upsert: true, new: true }
      );
    }
  }

  for (const c of DEMO_COUPONS) {
    await Models.Coupon.findOneAndUpdate(
      { code: c.code },
      {
        $set: {
          title: c.title,
          description: c.description,
          discountType: c.discountType,
          discountValue: c.discountValue,
          minOrderAmount: c.minOrderAmount,
          maxDiscountAmount: c.maxDiscountAmount,
          firstOrderOnly: c.firstOrderOnly,
          validFrom: new Date('2025-01-01'),
          validUntil: new Date(c.validUntil),
          isActive: c.isActive,
        },
      },
      { upsert: true, new: true }
    );
  }

  console.log('Seed completed cleanly.');
  process.exit(0);
}

runSeed().catch((err) => {
  console.error(err);
  process.exit(1);
});
