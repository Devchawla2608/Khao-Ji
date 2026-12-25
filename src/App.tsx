import React, { useEffect } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import { AppProvider, useApp } from './context/AppContext';
import { Layout } from './components/Layout';
import { HomePage } from './pages/HomePage';
import { RestaurantsPage } from './pages/RestaurantsPage';
import { RestaurantDetailPage } from './pages/RestaurantDetailPage';
import { SearchPage } from './pages/SearchPage';
import { CartCheckoutPage } from './pages/CartCheckoutPage';
import { OrdersPage } from './pages/OrdersPage';
import { FavoritesPage, OffersPage } from './pages/OffersFavoritesPage';
import { AuthPage } from './pages/AuthPage';
import { ProfileAddressesPage } from './pages/ProfileAddressesPage';
import { PortalPage } from './pages/PortalPage';
import { RestaurantDashboardPage } from './pages/RestaurantDashboardPage';
import { DeliveryDashboardPage } from './pages/DeliveryDashboardPage';
import { getPartnerTypeForUser } from './lib/types';

const MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

function isPartnerAllowedPath(path: string, partnerType: 'RESTAURANT' | 'DELIVERY'): boolean {
  if (path === '/profile' || path === '/login' || path === '/register') return true;
  if (partnerType === 'RESTAURANT') return path.startsWith('/restaurant-dashboard');
  return path.startsWith('/delivery-dashboard');
}

function AppRouter() {
  const { path, user, navigate } = useApp();
  const partnerType = getPartnerTypeForUser(user);
  const partnerHome =
    partnerType === 'RESTAURANT'
      ? '/restaurant-dashboard'
      : partnerType === 'DELIVERY'
      ? '/delivery-dashboard'
      : null;

  useEffect(() => {
    if (partnerType && partnerHome && !isPartnerAllowedPath(path, partnerType)) {
      if (window.location.pathname !== partnerHome) {
        window.history.replaceState({}, '', partnerHome);
      }
      navigate(partnerHome);
    }
  }, [partnerType, partnerHome, path, navigate]);

  const renderRoute = () => {
    // Keep Restaurant & Delivery users strictly on their partner dashboards (never the customer shopping home page)
    if (partnerType && !isPartnerAllowedPath(path, partnerType)) {
      return partnerType === 'RESTAURANT' ? <RestaurantDashboardPage /> : <DeliveryDashboardPage />;
    }

    if (path === '/' || path === '') return <HomePage />;
    if (path === '/restaurants') return <RestaurantsPage />;
    if (path.startsWith('/restaurants/')) {
      const slug = decodeURIComponent(path.replace('/restaurants/', '').split('/')[0]);
      return <RestaurantDetailPage slug={slug} />;
    }
    if (path === '/search') return <SearchPage />;
    if (path === '/cart' || path === '/checkout') return <CartCheckoutPage />;
    if (path === '/orders') return <OrdersPage />;
    if (path.startsWith('/orders/')) {
      const id = decodeURIComponent(path.replace('/orders/', '').split('/')[0]);
      return <OrdersPage orderId={id} />;
    }
    if (path === '/offers') return <OffersPage />;
    if (path === '/favorites') return <FavoritesPage />;
    if (path === '/login') return <AuthPage mode="login" />;
    if (path === '/register') return <AuthPage mode="register" />;
    if (path === '/profile') return <ProfileAddressesPage tab="profile" />;
    if (path === '/addresses') return <ProfileAddressesPage tab="addresses" />;
    if (path.startsWith('/restaurant-dashboard')) return <RestaurantDashboardPage />;
    if (path.startsWith('/delivery-dashboard')) return <DeliveryDashboardPage />;
    if (path.startsWith('/admin')) return <PortalPage portal="admin" />;
    return <HomePage />;
  };

  return <Layout>{renderRoute()}</Layout>;
}

export default function App() {
  const content = (
    <AppProvider>
      <AppRouter />
    </AppProvider>
  );

  if (MAPS_API_KEY) {
    return (
      <APIProvider apiKey={MAPS_API_KEY} language="en" region="IN">
        {content}
      </APIProvider>
    );
  }

  return content;
}
