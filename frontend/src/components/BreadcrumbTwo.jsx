import React from 'react'
import { Link } from 'react-router-dom'

// Breadcrumb for the product page: Home › Shop › Category › Subcategory › Product.
const BreadcrumbTwo = ({ title = 'Product Details', product, breadcrumbs = [] }) => {
    const trail = breadcrumbs.map(({ name, slug, path }) => ({
        name, url: `/shop?category=${encodeURIComponent(slug ?? path.split('/').filter(Boolean).pop())}`,
    }))
    const name = product?.name ?? title
    const current = name.length > 48 ? `${name.slice(0, 46).replace(/\s+\S*$/, '')}…` : name
    const crumbs = [{ name: 'Shop', url: '/shop' }, ...trail]
    return (
        <div className="breadcrumb py-26 bg-color-one">
            <div className="container container-lg">
                <div className="breadcrumb-wrapper flex-between flex-wrap gap-16">
                    <h6 className="mb-0">{title}</h6>
                    <ul className="flex-align gap-8 flex-wrap">
                        <li className="text-sm">
                            <Link to="/" className="text-main-600 flex-align gap-8">
                                <i className="ph ph-house" />
                                Home
                            </Link>
                        </li>
                        {crumbs.map((c) => (
                            <React.Fragment key={c.url}>
                                <li className="flex-align text-gray-500">
                                    <i className="ph ph-caret-right" />
                                </li>
                                <li className="text-sm">
                                    <Link to={c.url} className="text-main-600 flex-align gap-8">{c.name}</Link>
                                </li>
                            </React.Fragment>
                        ))}
                        <li className="flex-align text-gray-500">
                            <i className="ph ph-caret-right" />
                        </li>
                        <li className="text-sm text-neutral-600" aria-current="page">{current}</li>
                    </ul>
                </div>
            </div>
        </div>
    )
}

export default BreadcrumbTwo
