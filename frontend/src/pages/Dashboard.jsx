import React from 'react';
import {Navigate,useLocation} from 'react-router-dom';

// Keep old cabinet links valid while using the single Marketplace editor.
export default function Dashboard(){
  const {search,hash,state}=useLocation();
  return <Navigate to={{pathname:'/dashboard/services/marketplace',search,hash}} state={state} replace/>;
}
